'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Badge } from '@/components/ui';
import { ReceiptDoc } from '@/components/receipt-doc';
import { CameraScannerDialog } from '@/components/camera-scanner';
import { UnknownBarcodeDialog, type ScanIssue } from '@/components/unknown-barcode-dialog';
import { normalizeScanValue, checkFormat, type ScanSource } from '@/lib/scan';
import { useToast } from '@/components/toast';
import { money, todayISO } from '@/lib/format';
import { computeLine, GST_RATES } from '@/lib/gst';
import {
  ScanLine,
  Plus,
  Minus,
  Trash2,
  Loader2,
  Printer,
  Receipt as ReceiptIcon,
  PauseCircle,
  X,
  Zap,
  PackageSearch,
  Camera,
} from 'lucide-react';

interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  sale_price: number;
  gst_rate: number;
  hsn_code: string | null;
  unit: string;
  stock: number;
  image_url?: string | null;
  is_active?: number;
  status?: string;
}
interface Customer {
  id: string;
  name: string;
  gstin: string | null;
  state_code: string;
}
interface CartLine {
  product_id: string;
  description: string;
  unit_price: number;
  qty: number;
  gst_rate: number;
  discount_pct: number;
  hsn_code: string | null;
  unit: string;
  stock: number;
}
interface ReceiptData {
  invoice: Record<string, any>;
  items: Array<Record<string, any>>;
  org: Record<string, any>;
}
interface ZReport {
  date: string;
  sales: { count: number; total: number; tax: number; byMode: Array<{ mode: string; c: number; total: number }> };
  receipts: Array<{ mode: string; c: number; total: number }>;
  payouts: Array<{ mode: string; c: number; total: number }>;
  expenses: { count: number; total: number };
  purchases: { count: number; total: number };
}

const PAY_MODES = ['CASH', 'UPI', 'CARD', 'BANK', 'CREDIT'] as const;

export default function PosPage() {
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [paymentMode, setPaymentMode] = useState<(typeof PAY_MODES)[number]>('CASH');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [billDisc, setBillDisc] = useState(0); // bill-level discount %
  const [tab, setTab] = useState<'bill' | 'recent'>('bill');
  const [scanIssue, setScanIssue] = useState<ScanIssue | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [scanPaused, setScanPaused] = useState(false);
  const [recent, setRecent] = useState<Array<Record<string, any>>>([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [z, setZ] = useState<ZReport | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pr, cu, zr] = await Promise.all([
        fetch('/api/products').then((r) => r.json()),
        fetch('/api/customers').then((r) => r.json()),
        fetch(`/api/reports/zreport?date=${todayISO()}`).then((r) => r.json()),
      ]);
      setProducts((pr.products || []) as Product[]);
      setCustomers((cu.customers || []) as Customer[]);
      setZ(zr as ZReport);
    } catch {
      toast('error', 'Could not load POS data');
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
    scanRef.current?.focus();
    // Deep-link from customer cards: /pos?customer=<id>
    try {
      const cid = new URLSearchParams(window.location.search).get('customer');
      if (cid) setCustomerId(cid);
    } catch { /* no-op */ }
  }, [loadAll]);

  // Scanner status: paused while focus sits in any editable control/dialog (§5.1)
  useEffect(() => {
    function evalFocus() {
      const el = document.activeElement as HTMLElement | null;
      const typing =
        !!el &&
        (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      setScanPaused((typing && el !== scanRef.current) || !!scanIssue || camOpen);
    }
    const onBlur = () => setTimeout(evalFocus, 0);
    document.addEventListener('focusin', evalFocus);
    document.addEventListener('focusout', onBlur);
    evalFocus();
    return () => {
      document.removeEventListener('focusin', evalFocus);
      document.removeEventListener('focusout', onBlur);
    };
  }, [scanIssue, camOpen]);

  // Shared scan pipeline: normalize → local exact match → authoritative server lookup (§5.4, §9.3)
  async function resolveScan(raw: string, source: ScanSource) {
    const value = normalizeScanValue(raw);
    if (!value) return;
    const fmt = checkFormat(value);
    if (!fmt.valid) {
      toast('error', fmt.reason || 'Unsupported scan');
      return;
    }
    const local =
      products.find((x) => x.barcode && x.barcode === value) ||
      products.find((x) => x.sku && x.sku.toUpperCase() === value.toUpperCase());
    if (local) {
      if (local.status && local.status !== 'ACTIVE') {
        setScanIssue({ kind: 'inactive', value, format: fmt.format, product: local as any });
        return;
      }
      addProduct(local);
      toast('success', `${local.name} added · ${Number(local.stock) > 0 ? `${local.stock} in stock` : 'out of stock'}`);
      return;
    }
    // Server-side tenant-scoped lookup (authoritative; catches stale client list)
    try {
      const res = await fetch(`/api/products/scan?code=${encodeURIComponent(value)}`);
      const data = await res.json();
      if (res.ok && data.product) {
        if (data.product.status && data.product.status !== 'ACTIVE') {
          setScanIssue({ kind: 'inactive', value, format: fmt.format, product: data.product });
          return;
        }
        addProduct(data.product as Product);
        toast('success', `${data.product.name} added · ${Number(data.product.stock) > 0 ? `${data.product.stock} in stock` : 'out of stock'}`);
        return;
      }
    } catch { /* fall through to unknown dialog */ }
    setScanIssue({ kind: 'unknown', value, format: fmt.format });
  }

  useEffect(() => {
    if (tab !== 'recent') return;
    let alive = true;
    setRecentLoading(true);
    fetch('/api/invoices?limit=30')
      .then((r) => r.json())
      .then((d) => { if (alive) setRecent(Array.isArray(d) ? d : d.invoices || []); })
      .catch(() => {})
      .finally(() => { if (alive) setRecentLoading(false); });
    return () => { alive = false; };
  }, [tab]);

  // ---------- cart ----------
  function addProduct(p: Product) {
    if (p.is_active === 0) {
      toast('error', `${p.name} is inactive`);
      return;
    }
    setCart((xs) => {
      const found = xs.find((l) => l.product_id === p.id);
      if (found) {
        return xs.map((l) => (l.product_id === p.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...xs,
        {
          product_id: p.id,
          description: p.name,
          unit_price: Number(p.sale_price) || 0,
          qty: 1,
          gst_rate: Number(p.gst_rate) || 0,
          discount_pct: 0,
          hsn_code: p.hsn_code,
          unit: p.unit || 'PCS',
          stock: Number(p.stock) || 0,
        },
      ];
    });
  }

  function setQty(id: string, qty: number) {
    setCart((xs) => (qty <= 0 ? xs.filter((l) => l.product_id !== id) : xs.map((l) => (l.product_id === id ? { ...l, qty } : l))));
  }
  function setPrice(id: string, unit_price: number) {
    setCart((xs) => xs.map((l) => (l.product_id === id ? { ...l, unit_price: Math.max(0, unit_price) } : l)));
  }
  function setLineGst(id: string, gst_rate: number) {
    setCart((xs) => xs.map((l) => (l.product_id === id ? { ...l, gst_rate } : l)));
  }
  function setLineDisc(id: string, discount_pct: number) {
    setCart((xs) =>
      xs.map((l) => (l.product_id === id ? { ...l, discount_pct: Math.min(100, Math.max(0, discount_pct)) } : l)),
    );
  }

  // ---------- scan / search (Enter = barcode gun commit, exactly once per scan) ----------
  function onScanKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    const lower = raw.toLowerCase();
    const hit =
      products.find((p) => p.barcode && p.barcode === raw) ||
      products.find((p) => p.sku.toLowerCase() === lower) ||
      products.find((p) => p.name.toLowerCase() === lower);
    if (hit) {
      addProduct(hit);
      setQuery('');
      toast('success', `${hit.name} added · ${Number(hit.stock) > 0 ? `${hit.stock} in stock` : 'out of stock'}`);
      scanRef.current?.focus();
      return;
    }
    if (/\d/.test(raw)) {
      // Contains digits → treat as a product code: full scan pipeline
      // (normalize → exact match → server lookup → unknown/inactive dialog)
      setQuery('');
      void resolveScan(raw, 'manual');
      scanRef.current?.focus();
      return;
    }
    // Plain text → keep the query as a filter — the grid below shows matches
    const matches = filtered.length;
    toast('error', matches ? `${matches} match${matches > 1 ? 'es' : ''} — tap one to add` : `No product for "${raw}"`);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.filter((p) => p.is_active !== 0);
    return products.filter(
      (p) =>
        p.is_active !== 0 &&
        (p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)),
    );
  }, [products, query]);

  // ---------- totals (mirrors server exactly: per-line disc → bill disc → round) ----------
  const totals = useMemo(() => {
    const b = Math.min(100, Math.max(0, billDisc)) / 100;
    let subtotal = 0;
    let tax = 0;
    let lineDisc = 0;
    let preBillGross = 0;
    for (const l of cart) {
      const r = computeLine({ qty: l.qty, unit_price: l.unit_price, discount_pct: l.discount_pct || 0, gst_rate: l.gst_rate }, false);
      const rawGross = Number(l.qty) * Number(l.unit_price);
      const ld = rawGross * ((l.discount_pct || 0) / 100);
      lineDisc += ld;
      preBillGross += rawGross;
      const taxable = Math.round(r.taxable * (1 - b) * 100) / 100;
      const t = Math.round(r.tax * (1 - b) * 100) / 100;
      subtotal += taxable;
      tax += t;
    }
    const billDiscAmt = Math.round(preBillGross * b * 100) / 100;
    const gross = subtotal + tax;
    const total = Math.round(gross);
    return {
      subtotal: Math.round(subtotal * 100) / 100,
      tax: Math.round(tax * 100) / 100,
      lineDisc: Math.round(lineDisc * 100) / 100,
      billDiscAmt,
      discountTotal: Math.round((lineDisc + billDiscAmt) * 100) / 100,
      total,
      roundOff: Math.round((total - gross) * 100) / 100,
    };
  }, [cart, billDisc]);

  const customer = customers.find((c) => c.id === customerId);

  // ---------- checkout ----------
  async function charge() {
    if (!cart.length || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((l) => ({
            product_id: l.product_id,
            description: l.description,
            qty: l.qty,
            unit_price: l.unit_price,
            gst_rate: l.gst_rate,
            discount_pct: l.discount_pct || 0,
            hsn_code: l.hsn_code,
            unit: l.unit,
          })),
          customer_id: customerId || null,
          customer_name: customer?.name || 'Walk-in Customer',
          status: 'SENT',
          payment_mode: paymentMode,
          pay_now: paymentMode !== 'CREDIT',
          bill_discount_pct: billDisc || undefined,
          issue_date: todayISO(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checkout failed');
      // Server confirmed — now fetch the committed invoice for the receipt.
      const full = await fetch(`/api/invoices/${data.id}`).then((r) => r.json());
      setReceipt(full as ReceiptData);
      setCart([]);
      setCustomerId('');
      setQuery('');
      setBillDisc(0);
      loadAll(); // refresh stock + day summary
      toast('success', `Bill ${data.number} confirmed by server`);
    } catch (e) {
      toast('error', (e as Error).message); // bill NOT shown as saved
    } finally {
      setBusy(false);
      scanRef.current?.focus();
    }
  }

  async function holdBill() {
    if (!cart.length || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((l) => ({
            product_id: l.product_id,
            description: l.description,
            qty: l.qty,
            unit_price: l.unit_price,
            gst_rate: l.gst_rate,
            discount_pct: l.discount_pct || 0,
            hsn_code: l.hsn_code,
            unit: l.unit,
          })),
          customer_id: customerId || null,
          customer_name: customer?.name || 'Walk-in Customer',
          status: 'DRAFT',
          bill_discount_pct: billDisc || undefined,
          issue_date: todayISO(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not hold bill');
      toast('success', `Held as draft ${data.number} — resume from Invoices`);
      setCart([]);
      setCustomerId('');
      setBillDisc(0);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
      scanRef.current?.focus();
    }
  }

  const receiptInv = receipt?.invoice;

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="no-print shrink-0">
        <PageHeader
          title="POS Billing"
          subtitle="Scan a barcode or search — add items, pick a tender, charge. Every bill is confirmed by the server before it shows as saved."
          actions={
            <Badge tone="indigo">
              <Zap size={11} /> {z ? `${z.sales.count} bills · ${money(z.sales.total)} today` : 'Loading day…'}
            </Badge>
          }
        />
      </div>

      <div className="no-print grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,1fr)] lg:items-start">
        {/* ===== Left: scan + product gallery ===== */}
        <section className="flex min-w-0 flex-col lg:col-span-1">
          <div className="relative shrink-0">
            <ScanLine size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-600" />
            <input
              ref={scanRef}
              className="input py-3 pl-11 text-base"
              placeholder="Scan barcode / type SKU or product name, press Enter…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onScanKey}
              autoComplete="off"
            />
            {query ? (
              <button
                onClick={() => setQuery('')}
                aria-label="Clear product search"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:bg-ink-100"
              >
                <X size={15} />
              </button>
            ) : null}
          </div>

          {/* Scanner status + camera fallback (§5.1 / Mode C) */}
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <span
              className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                scanPaused ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
              }`}
              title={
                scanPaused
                  ? 'Focus is in another field or dialog — scanner input is paused'
                  : 'Scanner input ready — USB/Bluetooth scanners type into this box'
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${scanPaused ? 'bg-amber-500' : 'animate-pulse bg-emerald-500'}`}
              />
              {scanPaused ? 'Paused — editing a field' : 'Ready to scan'}
            </span>
            <button
              type="button"
              onClick={() => setCamOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-[11px] font-bold text-ink-600 hover:border-brand-400 hover:text-brand-700"
            >
              <Camera size={13} /> Scan with camera
            </button>
          </div>

          {/* Let the document own vertical scrolling. A nested product scroller
              was trapping wheel/touch input and hiding the day summary. */}
          <div className="mt-3 min-w-0 pr-1 pb-1">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {filtered.slice(0, 60).map((p) => (
                <button
                  key={p.id}
                  onClick={() => addProduct(p)}
                  aria-label={`Add ${p.name} to bill`}
                  className="group flex min-w-0 flex-col rounded-xl border border-ink-200 bg-white p-3 text-left transition-all hover:border-brand-400 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 active:scale-[0.98]"
                >
                  <div className="mb-2 flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink-100">
                    {p.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <PackageSearch size={20} className="text-ink-400" />
                    )}
                  </div>
                  <p className="line-clamp-2 min-h-8 break-words text-[13px] font-semibold leading-4 text-ink-900">{p.name}</p>
                  <div className="mt-2 flex min-w-0 items-end justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-extrabold tabular-nums text-brand-700">{money(p.sale_price)}</span>
                    <span className={`shrink-0 text-[10px] font-bold ${Number(p.stock) <= 0 ? 'text-rose-600' : 'text-ink-400'}`}>
                      {Number(p.stock) <= 0 ? 'OUT' : `${p.stock} left`}
                    </span>
                  </div>
                </button>
              ))}
              {!filtered.length ? (
                <p className="col-span-full py-10 text-center text-sm text-ink-400">
                  No product matches “{query}”. Try the SKU, name or barcode.
                </p>
              ) : null}
            </div>
          </div>
        </section>

          {/* ===== Right: current bill ===== */}
        <section className="flex h-[min(82vh,760px)] min-h-[480px] max-h-[calc(100vh-5.5rem)] min-w-0 flex-col overflow-hidden rounded-2xl border border-ink-200 bg-white lg:sticky lg:top-20 lg:self-start">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex gap-1 rounded-lg bg-ink-100 p-1">
                <button
                  onClick={() => setTab('bill')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${tab === 'bill' ? 'bg-white text-ink-900 shadow-card' : 'text-ink-500 hover:text-ink-700'}`}
                >
                  Current bill{cart.length ? ` (${cart.length})` : ''}
                </button>
                <button
                  onClick={() => setTab('recent')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${tab === 'recent' ? 'bg-white text-ink-900 shadow-card' : 'text-ink-500 hover:text-ink-700'}`}
                >
                  Recent bills
                </button>
              </div>
              <span className="hidden shrink-0 rounded-full bg-ink-50 px-2 py-0.5 text-[10px] font-bold text-ink-500 tabular-nums sm:inline">
                {cart.length} lines · {cart.reduce((count, line) => count + line.qty, 0)} units
              </span>
            </div>
            {tab === 'bill' && cart.length ? (
              <button onClick={() => { setCart([]); setBillDisc(0); }} className="shrink-0 text-xs font-semibold text-ink-400 hover:text-rose-600">
                Clear
              </button>
            ) : null}
          </div>

{tab === 'recent' ? (
            <div className="flex-1 overflow-y-auto px-3 py-2">
              {recentLoading ? (
                <p className="px-2 py-8 text-center text-xs text-ink-400">Loading recent bills…</p>
              ) : !recent.length ? (
                <p className="px-2 py-8 text-center text-xs text-ink-400">No bills recorded yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {recent.map((r) => {
                    const st = r.effective_status || r.status;
                    const today = r.issue_date === todayISO();
                    return (
                      <li key={r.id}>
                        <Link
                          href={`/invoices/${r.id}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-ink-200 px-3 py-2.5 hover:border-brand-400 hover:bg-brand-50/50"
                        >
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-[13px] font-bold text-ink-900">{r.number}</span>
                              {today ? <Badge tone="indigo">TODAY</Badge> : null}
                            </span>
                            <span className="block truncate text-[11px] text-ink-500">
                              {r.customer_name} · {r.issue_date}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block text-sm font-extrabold tabular-nums text-ink-900">{money(r.total)}</span>
                            <Badge tone={st === 'PAID' ? 'green' : st === 'OVERDUE' ? 'red' : st === 'DRAFT' ? 'amber' : 'indigo'}>
                              {st}
                            </Badge>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="px-1 py-2 text-center text-[10px] text-ink-400">Latest 30 bills · tap to open the full invoice</p>
            </div>
          ) : (
          <div className="min-h-[140px] flex-1 overflow-y-auto px-3 py-2">
            {/* Cart items scroll independently only when the bill is longer than
                the visible area. Do not contain overscroll; allow page scrolling
                to continue when this list reaches either edge. */}
            {!cart.length ? (
              <div className="flex min-h-[140px] flex-col items-center justify-center px-2 py-5 text-center">
                <PackageSearch size={22} className="mb-2 text-ink-300" />
                <p className="text-xs font-semibold text-ink-500">Your bill is empty</p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-400">Scan a barcode or tap a product to add it here.</p>
              </div>
            ) : (
              <ul className="space-y-2">
                {cart.map((l) => (
                  <li key={l.product_id} className="min-w-0 rounded-xl border border-ink-200 p-2.5">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 break-words text-[13px] font-semibold leading-tight text-ink-900">{l.description}</p>
                      <button
                        onClick={() => setQty(l.product_id, 0)}
                        aria-label={`Remove ${l.description}`}
                        className="shrink-0 rounded p-1 text-ink-300 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div className="mt-2 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                      <div className="flex shrink-0 items-center rounded-lg border border-ink-200">
                        <button onClick={() => setQty(l.product_id, l.qty - 1)} aria-label={`Decrease ${l.description} quantity`} className="px-2 py-1.5 text-ink-500 hover:text-brand-700">
                          <Minus size={13} />
                        </button>
                        <input
                          aria-label={`Quantity for ${l.description}`}
                          inputMode="numeric"
                          className="w-9 border-x border-ink-200 py-1.5 text-center text-xs font-bold tabular-nums outline-none"
                          value={l.qty}
                          onChange={(e) => setQty(l.product_id, Math.max(0, Number(e.target.value) || 0))}
                        />
                        <button onClick={() => setQty(l.product_id, l.qty + 1)} aria-label={`Increase ${l.description} quantity`} className="px-2 py-1.5 text-ink-500 hover:text-brand-700">
                          <Plus size={13} />
                        </button>
                      </div>
                      <div className="flex min-w-0 items-center justify-end gap-2">
                        <label className="shrink-0 text-[10px] text-ink-400" htmlFor={`price-${l.product_id}`}>Rate</label>
                        <input
                          id={`price-${l.product_id}`}
                          aria-label={`Unit price for ${l.description}`}
                          type="number"
                          min="0"
                          className="w-[76px] min-w-0 shrink-0 rounded-lg border border-ink-200 px-2 py-1.5 text-xs font-bold tabular-nums outline-none focus:border-brand-400"
                          value={l.unit_price}
                          onChange={(e) => setPrice(l.product_id, Number(e.target.value) || 0)}
                        />
                        <span className="min-w-[78px] text-right text-sm font-extrabold tabular-nums text-ink-900">
                          {money(Math.round(l.qty * l.unit_price * (1 - (l.discount_pct || 0) / 100) * 100) / 100)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-ink-400">
                        GST
                        <select
                          value={l.gst_rate}
                          onChange={(e) => setLineGst(l.product_id, Number(e.target.value))}
                          className="rounded-md border border-ink-200 bg-white px-1.5 py-1 text-[11px] font-bold text-ink-700 outline-none focus:border-brand-400"
                        >
                          {GST_RATES.map((g) => (
                            <option key={g} value={g}>{g}%</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-ink-400">
                        Disc %
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={l.discount_pct || 0}
                          onChange={(e) => setLineDisc(l.product_id, Number(e.target.value) || 0)}
                          className="w-14 rounded-md border border-ink-200 px-1.5 py-1 text-[11px] font-bold tabular-nums text-ink-700 outline-none focus:border-brand-400"
                        />
                      </label>
                      {l.discount_pct ? (
                        <span className="text-[10px] font-bold text-emerald-600">
                          −{money(Math.round(l.qty * l.unit_price * (l.discount_pct / 100) * 100) / 100)}
                        </span>
                      ) : null}
                    </div>
                    {l.stock > 0 && l.qty > l.stock ? (
                      <p className="mt-1 text-[10px] font-semibold text-rose-600">Only {l.stock} in stock</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
          )}

          {/* Fixed checkout area; cart line items scroll above it. */}
          <div className="shrink-0 border-t border-ink-100 bg-white p-3 sm:p-4">
            <label className="block">
              <span className="label">Customer</span>
              <select className="input py-2" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>

            <div className="mt-2.5">
              <span className="label">Tender</span>
              <div className="grid grid-cols-5 gap-1.5">
                {PAY_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={paymentMode === m}
                    onClick={() => setPaymentMode(m)}
                    className={`min-w-0 rounded-lg px-1.5 py-2 text-[10px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-1 ${
                      paymentMode === m
                        ? 'bg-brand-600 text-ink-900'
                        : 'border border-ink-200 bg-white text-ink-600 hover:bg-ink-50'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

<label className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-brand-700">Bill discount %</span>
              <input
                type="number"
                min={0}
                max={100}
                value={billDisc}
                onChange={(e) => setBillDisc(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                className="w-16 rounded-md border border-brand-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums text-ink-900 outline-none focus:border-brand-400"
              />
            </label>

            <dl className="mt-2.5 space-y-1 text-xs">
              <div className="flex justify-between text-ink-500">
                <dt>Subtotal (taxable)</dt><dd className="tabular-nums">{money(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-ink-500">
                <dt>GST (CGST+SGST / IGST)</dt><dd className="tabular-nums">{money(totals.tax)}</dd>
              </div>
              {totals.roundOff !== 0 ? (
                <div className="flex justify-between text-ink-500">
                  <dt>Round-off</dt><dd className="tabular-nums">{money(totals.roundOff)}</dd>
                </div>
              ) : null}
              {totals.lineDisc > 0 ? (
                <div className="flex justify-between text-emerald-600">
                  <dt>Line discounts</dt>
                  <dd className="tabular-nums">−{money(totals.lineDisc)}</dd>
                </div>
              ) : null}
              {totals.billDiscAmt > 0 ? (
                <div className="flex justify-between text-emerald-600">
                  <dt>Bill discount ({billDisc}%)</dt>
                  <dd className="tabular-nums">−{money(totals.billDiscAmt)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-dashed border-ink-200 pt-1.5 text-sm font-extrabold text-ink-900">
                <dt>Total</dt><dd className="tabular-nums">{money(totals.total)}</dd>
              </div>
            </dl>

            <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_44px] gap-2">
              <button
                type="button"
                className="btn-primary min-h-11 min-w-0 justify-center py-2.5 text-sm"
                disabled={busy || !cart.length}
                onClick={charge}
              >
                {busy ? <Loader2 size={17} className="animate-spin" /> : <ReceiptIcon size={17} />}
                <span className="truncate">{busy ? 'Processing…' : `Charge ${money(totals.total)}`}</span>
              </button>
              <button
                type="button"
                className="btn-secondary min-h-11 min-w-11 justify-center px-0"
                disabled={busy || !cart.length}
                onClick={holdBill}
                title="Save as server-side draft"
                aria-label="Hold bill as draft"
              >
                <PauseCircle size={16} />
              </button>
            </div>
            <p className="mt-1.5 text-center text-[10px] text-ink-400">
              {paymentMode === 'CREDIT' ? 'Credit sale — payment recorded later' : `Pay now via ${paymentMode} · server-confirmed`}
            </p>
          </div>
        </section>
      </div>

      {/* ===== Day summary ===== */}
      {!receipt ? (
        <section className={`no-print rounded-2xl border border-ink-200 bg-white p-3 sm:p-4 ${z ? 'print-area' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-ink-900">Day summary · {z?.date || todayISO()}</h2>
              <p className="mt-0.5 text-[11px] text-ink-400">Live totals from server-confirmed activity</p>
            </div>
            <button className="btn-secondary btn-sm" onClick={() => window.print()}>
              <Printer size={13} /> Print Z-report
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ['Sales', `${z?.sales.count || 0} bills`, money(z?.sales.total || 0)],
              ['Receipts in', `${(z?.receipts || []).length} modes`, money((z?.receipts || []).reduce((s, r) => s + r.total, 0))],
              ['Expenses', `${z?.expenses.count || 0} entries`, money(z?.expenses.total || 0)],
              ['Purchases', `${z?.purchases.count || 0} bills`, money(z?.purchases.total || 0)],
              ['GST collected', 'output tax', money(z?.sales.tax || 0)],
            ].map(([label, sub, val]) => (
              <div key={label} className="min-w-0 rounded-xl bg-ink-50 px-3 py-2">
                <p className="truncate text-[10px] font-bold uppercase tracking-widest text-ink-400">{label}</p>
                <p className="mt-0.5 truncate text-sm font-extrabold tabular-nums text-ink-900">{val}</p>
                <p className="truncate text-[10px] text-ink-400">{sub}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ===== Scan issue dialogs (§7.3 / §7.4) ===== */}
      {scanIssue ? (
        <UnknownBarcodeDialog
          issue={scanIssue}
          products={products as any}
          onClose={() => {
            setScanIssue(null);
            setTimeout(() => scanRef.current?.focus(), 0);
          }}
          onMapped={(prod) => {
            addProduct(prod as Product);
          }}
          onSearchInstead={(v) => {
            setQuery(v);
            setTimeout(() => scanRef.current?.focus(), 0);
          }}
        />
      ) : null}
      {camOpen ? (
        <CameraScannerDialog
          onClose={() => {
            setCamOpen(false);
            setTimeout(() => scanRef.current?.focus(), 0);
          }}
          onResult={(v) => {
            void resolveScan(v, 'camera');
          }}
        />
      ) : null}

      {/* ===== Receipt overlay (server-confirmed bill) ===== */}
      {receipt && receiptInv ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-950/50 p-4 backdrop-blur-sm print:static print:overflow-visible print:bg-transparent print:p-0 print:backdrop-blur-none">
          <div className="mt-8 w-full max-w-md">
            <div className="print-area overflow-hidden rounded-2xl bg-white shadow-pop">
              <ReceiptDoc variant="receipt" invoice={receiptInv} items={receipt.items || []} org={receipt.org || {}} />
            </div>
            <div className="mt-3 flex gap-2 no-print">
              <button className="btn-primary flex-1" onClick={() => window.print()}>
                <Printer size={16} /> Print receipt
              </button>
              <button
                className="btn-secondary flex-1"
                onClick={() => {
                  setReceipt(null);
                  scanRef.current?.focus();
                }}
              >
                New bill
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
