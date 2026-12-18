'use client';

/**
 * Scan-result dialog: unknown barcode (§7.3) and inactive product (§7.4).
 * The scanned value is preserved while the dialog is open.
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui';
import { Search, Plus, Link2, X, PackageSearch, Ban, ExternalLink } from 'lucide-react';

interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  stock: number;
  status?: string;
  sale_price: number;
}

export interface ScanIssue {
  kind: 'unknown' | 'inactive';
  value: string;
  format?: string;
  product?: Product;
}

interface Props {
  issue: ScanIssue;
  products: Product[];
  onClose: () => void;
  /** Called after a successful barcode→product mapping or when adding found item. */
  onMapped: (product: Product) => void;
  /** Push value into the POS search box (search existing products). */
  onSearchInstead: (value: string) => void;
}

export function UnknownBarcodeDialog({ issue, products, onClose, onMapped, onSearchInstead }: Props) {
  const { toast } = useToast();
  const [filter, setFilter] = useState('');
  const [mapping, setMapping] = useState<string | null>(null);

  const matches = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const base = products.filter((p) => p.barcode !== issue.value);
    if (!q) return base.slice(0, 30);
    return base
      .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
      .slice(0, 30);
  }, [products, filter, issue.value]);

  async function mapTo(productId: string) {
    setMapping(productId);
    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ barcode: issue.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Mapping failed');
      const product = products.find((p) => p.id === productId);
      toast('success', `Barcode mapped to ${product?.name || 'product'} — added to bill`);
      if (product) onMapped({ ...product, barcode: issue.value });
      onClose();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setMapping(null);
    }
  }

  if (issue.kind === 'inactive') {
    const p = issue.product;
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink-950/50 p-4 backdrop-blur-sm">
        <div className="absolute inset-0" onClick={onClose} />
        <div className="relative w-full max-w-md rounded-2xl border border-ink-200 bg-white p-5 shadow-pop">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <Ban size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-ink-900">Product is inactive</h2>
              <p className="mt-0.5 text-xs text-ink-500">
                <strong>{p?.name}</strong> ({p?.sku}) is not active in this store, so it was not added to the bill.
              </p>
              <p className="mt-2 break-all font-mono text-[11px] text-ink-400">Scanned: {issue.value}</p>
            </div>
            <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" aria-label="Close">
              <X size={16} />
            </button>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button className="btn-secondary btn-sm" onClick={onClose}>Keep scanning</button>
            {p ? (
              <Link href={`/products/${p.id}`} className="btn-primary btn-sm">
                <ExternalLink size={14} /> Review product
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-ink-950/50 p-4 pt-[8vh] backdrop-blur-sm">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop">
        <div className="flex items-start justify-between gap-3 border-b border-ink-100 px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
              <PackageSearch size={16} className="text-amber-600" /> Barcode not registered
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">The scanned code does not match a product in this store.</p>
            <p className="mt-1.5 break-all rounded-md bg-ink-50 px-2 py-1 font-mono text-xs font-bold text-ink-800">
              {issue.value}
            </p>
            {issue.format ? <p className="mt-1 text-[10px] text-ink-400">Detected format: {issue.format}</p> : null}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="border-b border-ink-100 px-4 py-3">
          <p className="label mb-1.5">Map to an existing product</p>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              autoFocus
              className="input py-2 pl-9 text-sm"
              placeholder="Search by name or SKU…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto">
            {matches.map((p) => (
              <li key={p.id}>
                <button
                  onClick={() => mapTo(p.id)}
                  disabled={!!mapping}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-ink-200 px-3 py-2 text-left hover:border-brand-400 hover:bg-brand-50/50 disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold text-ink-900">{p.name}</span>
                    <span className="block text-[10px] text-ink-500">
                      {p.sku} · {Number(p.stock) > 0 ? `${p.stock} in stock` : 'out of stock'}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold text-brand-700">
                    <Link2 size={13} />
                    {mapping === p.id ? 'Mapping…' : 'Map & add'}
                  </span>
                </button>
              </li>
            ))}
            {!matches.length ? (
              <li className="px-2 py-4 text-center text-xs text-ink-400">No products match that search.</li>
            ) : null}
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <button
            className="btn-ghost btn-sm"
            onClick={() => {
              onSearchInstead(issue.value);
              onClose();
            }}
          >
            <Search size={14} /> Search catalogue instead
          </button>
          <span className="flex gap-2">
            <button className="btn-secondary btn-sm" onClick={onClose}>Cancel</button>
            <Link
              href={`/products/new?barcode=${encodeURIComponent(issue.value)}`}
              className="btn-primary btn-sm"
            >
              <Plus size={14} /> New product with this code
            </Link>
          </span>
        </div>
        <div className="border-t border-ink-100 bg-ink-50/60 px-4 py-2 text-[10px] text-ink-400">
          Mapping and product creation require <Badge tone="indigo">product:manage</Badge> — your server role is checked.
        </div>
      </div>
    </div>
  );
}
