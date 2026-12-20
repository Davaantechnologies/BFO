import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, num, compactMoney, fmtDate } from '@/lib/format';
import { PageHeader, Card, Badge, EmptyState, StatCard } from '@/components/ui';
import InventoryAdjuster from '@/components/inventory-adjuster';
import {
  Boxes, AlertTriangle, Search, Package, Warehouse, Plus,
  ArrowUpRight, ArrowDownRight,
} from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; low?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/inventory', 'http://internal'));
  if (!orgId) return null;
  const sp = await searchParams;
  const q = (sp.q || '').trim();
  const onlyLow = sp.low === '1';

  const levels = (await db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.unit, p.reorder_level, p.purchase_price, p.sale_price, p.status,
              COALESCE(SUM(il.qty), 0) AS stock,
              COALESCE(SUM(il.qty * p.purchase_price), 0) AS stock_value
       FROM products p
       LEFT JOIN inventory_levels il ON il.product_id = p.id
       WHERE p.org_id = ?
       GROUP BY p.id
       ORDER BY (CASE WHEN p.reorder_level > 0 AND COALESCE(SUM(il.qty),0) <= p.reorder_level THEN 0 ELSE 1 END), p.name`,
    )
    .all(orgId)) as Array<Record<string, any>>;

  const perWarehouse = (await db
    .prepare(
      `SELECT w.name AS warehouse, COUNT(DISTINCT il.product_id) AS skus, COALESCE(SUM(il.qty),0) AS units,
              COALESCE(SUM(il.qty * p.purchase_price),0) AS value
       FROM warehouses w
       LEFT JOIN inventory_levels il ON il.warehouse_id = w.id
       LEFT JOIN products p ON p.id = il.product_id
       WHERE w.org_id = ?
       GROUP BY w.id ORDER BY w.is_default DESC`,
    )
    .all(orgId)) as Array<Record<string, any>>;

  const moves = (await db
    .prepare(
      `SELECT s.*, p.sku, p.name AS product_name, w.name AS warehouse, u.name AS actor
       FROM stock_moves s
       JOIN products p ON p.id = s.product_id
       LEFT JOIN warehouses w ON w.id = s.warehouse_id
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.org_id = ? ORDER BY s.created_at DESC, s.rowid DESC LIMIT 40`,
    )
    .all(orgId)) as Array<Record<string, any>>;

  const totalValue = levels.reduce((s, r) => s + Number(r.stock_value), 0);
  const totalUnits = levels.reduce((s, r) => s + Number(r.stock), 0);
  const lowLevels = levels.filter((r) => r.reorder_level > 0 && Number(r.stock) <= Number(r.reorder_level));
  const outCount = levels.filter((r) => Number(r.stock) <= 0).length;

  // URL-driven filters (search + low-stock-only) — server rendered, shareable.
  const lc = q.toLowerCase();
  let view = levels;
  if (lc) view = view.filter((p) => String(p.name).toLowerCase().includes(lc) || String(p.sku).toLowerCase().includes(lc));
  if (onlyLow) view = view.filter((p) => p.reorder_level > 0 && Number(p.stock) <= Number(p.reorder_level));

  const lowChipHref = onlyLow
    ? `/inventory${q ? `?q=${encodeURIComponent(q)}` : ''}`
    : `/inventory?low=1${q ? `&q=${encodeURIComponent(q)}` : ''}`;

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${levels.length} SKUs across ${perWarehouse.length} warehouse${perWarehouse.length === 1 ? '' : 's'} · updated live from purchases, sales and adjustments`}
        actions={
          <>
            <InventoryAdjuster levels={plain(levels) as never} warehouses={plain(perWarehouse) as never} />
            <Link href="/products/new" className="btn-primary btn-sm">
              <Plus size={14} /> Add product
            </Link>
          </>
        }
      />

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Stock value"
          value={compactMoney(totalValue)}
          sub="At purchase cost"
          icon={<Package size={17} />}
        />
        <StatCard
          label="SKUs tracked"
          value={num(levels.length, 0)}
          sub={`${num(totalUnits, 0)} units on hand`}
          icon={<Boxes size={17} />}
        />
        <StatCard
          label="Need reordering"
          value={num(lowLevels.length, 0)}
          sub={outCount ? `${outCount} out of stock` : lowLevels.length ? 'At or below reorder level' : 'All stocked'}
          tone={outCount ? 'red' : lowLevels.length ? 'amber' : 'green'}
          icon={<AlertTriangle size={17} />}
        />
        <StatCard
          label="Warehouses"
          value={num(perWarehouse.length, 0)}
          sub={perWarehouse.length ? `${num(perWarehouse.reduce((s, w) => s + Number(w.units), 0), 0)} units stored` : 'None configured'}
          icon={<Warehouse size={17} />}
        />
      </div>

      {/* Reorder alert — traffic-light banner */}
      {lowLevels.length ? (
        <Card className="mt-5 border-amber-200 bg-gradient-to-r from-amber-50 to-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-bold text-amber-800">
                <AlertTriangle size={15} /> Reorder soon — {lowLevels.length} item{lowLevels.length === 1 ? '' : 's'} below level
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {lowLevels.slice(0, 8).map((p) => (
                  <span key={p.id} className="rounded-full border border-amber-200 bg-white px-2.5 py-1 text-xs text-amber-900">
                    <strong>{p.name}</strong> · {num(p.stock, 0)}/{num(p.reorder_level, 0)}
                  </span>
                ))}
                {lowLevels.length > 8 ? (
                  <span className="rounded-full border border-amber-200 bg-white px-2.5 py-1 text-xs font-semibold text-amber-700">
                    +{lowLevels.length - 8} more
                  </span>
                ) : null}
              </div>
            </div>
            <Link href={`/inventory?low=1${q ? `&q=${encodeURIComponent(q)}` : ''}`} className="btn-secondary btn-sm shrink-0">
              Show only these
            </Link>
          </div>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        {/* Stock table */}
        <Card className="overflow-hidden lg:col-span-2">
          <div className="border-b border-ink-100 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-ink-800">Stock levels</h2>
                <p className="text-xs text-ink-400">
                  {view.length === levels.length
                    ? `${levels.length} products`
                    : `${view.length} of ${levels.length} products`}
                  {onlyLow ? ' · low stock only' : ''}
                </p>
              </div>
              <form className="relative w-full sm:w-64 no-print" action="/inventory" method="GET">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  name="q"
                  defaultValue={q}
                  placeholder="Search product or SKU…"
                  className="input py-2 pl-9"
                />
                {onlyLow ? <input type="hidden" name="low" value="1" /> : null}
              </form>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 no-print">
              <Link
                href={`/inventory${q ? `?q=${encodeURIComponent(q)}` : ''}`}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  !onlyLow
                    ? 'border-brand-200 bg-brand-50 text-brand-700'
                    : 'border-ink-200 bg-white text-ink-600 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700'
                }`}
              >
                All stock
              </Link>
              <Link
                href={lowChipHref}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  onlyLow
                    ? 'border-amber-300 bg-[#fff6e5] text-[#b54708]'
                    : 'border-ink-200 bg-white text-ink-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700'
                }`}
              >
                ⚠ Low stock{lowLevels.length ? ` · ${lowLevels.length}` : ''}
              </Link>
              {q || onlyLow ? (
                <Link href="/inventory" className="rounded-full border border-ink-200 bg-white px-3 py-1 text-xs font-semibold text-ink-500 hover:bg-ink-50">
                  ✕ Clear
                </Link>
              ) : null}
              <Link href="/products" className="ml-auto text-xs font-semibold text-brand-600 hover:underline">
                Manage catalogue →
              </Link>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px]">
              <thead>
                <tr className="border-b border-ink-200">
                  <th className="th">Product</th>
                  <th className="th text-right">On hand</th>
                  <th className="th text-right">Reorder at</th>
                  <th className="th text-right">Value (cost)</th>
                  <th className="th">Health</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {view.map((p) => {
                  const low = p.reorder_level > 0 && Number(p.stock) <= Number(p.reorder_level);
                  const out = Number(p.stock) <= 0;
                  const edge = out ? 'bg-rose-500' : low ? 'bg-amber-400' : 'bg-transparent';
                  return (
                    <tr key={p.id} className={`relative transition-colors ${low ? 'bg-amber-50/40' : 'hover:bg-ink-50/70'}`}>
                      <td className="td relative">
                        <span className={`absolute left-0 top-0 h-full w-1 ${edge}`} aria-hidden />
                        <Link href={`/products/${p.id}`} className="block group">
                          <p className="font-medium text-ink-800 group-hover:text-brand-700 transition-colors">{p.name}</p>
                          <p className="font-mono text-[11px] text-ink-400">
                            {p.sku}{p.unit ? ` · ${p.unit}` : ''}
                          </p>
                        </Link>
                      </td>
                      <td className="td text-right">
                        <p className={`text-sm font-bold tabular-nums ${out ? 'text-rose-600' : low ? 'text-amber-700' : 'text-ink-900'}`}>
                          {num(p.stock)}
                        </p>
                        {p.reorder_level > 0 ? (
                          <p className="mt-0.5 text-[10px] tabular-nums text-ink-400">
                            {num(Math.max(0, Number(p.stock) - Number(p.reorder_level)))} above min
                          </p>
                        ) : null}
                      </td>
                      <td className="td text-right tabular-nums text-ink-500">{p.reorder_level ? num(p.reorder_level) : '—'}</td>
                      <td className="td text-right font-medium tabular-nums text-ink-800">{money(p.stock_value)}</td>
                      <td className="td">
                        {out ? <Badge tone="red">Out of stock</Badge> : low ? <Badge tone="amber">Low</Badge> : <Badge tone="green">Healthy</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!view.length ? (
            <div className="p-5">
              {levels.length && (q || onlyLow) ? (
                <EmptyState
                  icon={<Search size={36} />}
                  title="No products match"
                  body="Try a different search term, or clear the filters to see all stock."
                  action={<Link href="/inventory" className="btn-secondary btn-sm">Clear filters</Link>}
                />
              ) : (
                <EmptyState
                  icon={<Boxes size={36} />}
                  title="No products"
                  body="Add products to start tracking stock across warehouses."
                  action={
                    <Link href="/products/new" className="btn-primary btn-sm">
                      <Plus size={14} /> Add product
                    </Link>
                  }
                />
              )}
            </div>
          ) : null}
        </Card>

        {/* Right rail */}
        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink-800">
                <Warehouse size={15} className="text-brand-600" /> Warehouses
              </h3>
              <span className="text-xs text-ink-400">{num(totalUnits, 0)} units</span>
            </div>
            <ul className="mt-3 space-y-3.5">
              {perWarehouse.map((w) => {
                const share = totalValue > 0 ? Math.min(100, (Number(w.value) / totalValue) * 100) : 0;
                return (
                  <li key={w.warehouse}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-ink-800">{w.warehouse}</p>
                      <Badge tone="indigo">{w.skus} SKUs</Badge>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-ink-500">
                      <span>{num(w.units, 0)} units</span>
                      <span className="font-semibold tabular-nums text-ink-800">{money(w.value)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-100">
                      <div
                        className="h-full rounded-full bg-brand-600 transition-all"
                        style={{ width: `${share}%` }}
                        title={`${share.toFixed(0)}% of stock value`}
                      />
                    </div>
                  </li>
                );
              })}
              {!perWarehouse.length ? <li className="text-xs text-ink-400">No warehouses yet.</li> : null}
            </ul>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink-800">Movement log</h3>
              <span className="text-xs text-ink-400">Last {moves.length}</span>
            </div>
            <ol className="relative mt-3 max-h-[420px] space-y-3 overflow-y-auto pr-1">
              <span className="absolute left-[5px] top-2 bottom-2 w-px bg-ink-200" aria-hidden />
              {moves.map((m, i) => {
                const up = m.delta >= 0;
                return (
                  <li key={i} className="relative pl-5">
                    <span
                      className={`absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                        up ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                      aria-hidden
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-ink-700">{m.product_name}</p>
                        <p className="truncate text-[11px] text-ink-400">
                          {m.reason}{m.warehouse ? ` · ${m.warehouse}` : ''}{m.actor ? ` · ${m.actor}` : ''}
                        </p>
                      </div>
                      <span
                        className={`flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                          up ? 'bg-[#e9f6f0] text-[#16835d]' : 'bg-[#feecec] text-[#d92d20]'
                        }`}
                      >
                        {up ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                        {up ? '+' : ''}{num(m.delta, 0)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-ink-300">{fmtDate(m.created_at)}</p>
                  </li>
                );
              })}
              {!moves.length ? <li className="relative pl-5 text-xs text-ink-400">No movements yet.</li> : null}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
