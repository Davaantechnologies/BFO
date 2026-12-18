'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search,
  CornerDownLeft,
  ArrowUp,
  ArrowDown,
  Package,
  ReceiptText,
  Users,
  Truck,
  ShoppingCart,
  LayoutDashboard,
  Loader2,
} from 'lucide-react';

interface Result {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  href: string;
  score: number;
}

const TYPE_META: Record<string, { icon: React.ElementType; label: string }> = {
  page: { icon: LayoutDashboard, label: 'Pages & actions' },
  product: { icon: Package, label: 'Products & stock' },
  invoice: { icon: ReceiptText, label: 'Invoices' },
  customer: { icon: Users, label: 'Customers' },
  supplier: { icon: Truck, label: 'Suppliers' },
  purchase: { icon: ShoppingCart, label: 'Purchases' },
};

const ORDER = ['page', 'product', 'invoice', 'customer', 'supplier', 'purchase'];

/**
 * Unified search palette (Ctrl/⌘+K). Listens for the `bfo:open-search`
 * event dispatched by the shortcut manager or the top-bar button.
 * Ranking is BM25 server-side (src/lib/search.ts).
 */
export function SearchPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const openPalette = useCallback(() => {
    setOpen(true);
    setQ('');
    setResults([]);
    setActive(0);
    setTimeout(() => inputRef.current?.focus(), 30);
  }, []);

  useEffect(() => {
    const onEvent = () => openPalette();
    window.addEventListener('bfo:open-search', onEvent);
    return () => window.removeEventListener('bfo:open-search', onEvent);
  }, [openPalette]);

  // Debounced fetch
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (!term) {
      setResults([]);
      setBusy(false);
      return;
    }
    setBusy(true);
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        if (!res.ok) return;
        const data = await res.json();
        setResults((data.results || []) as Result[]);
        setActive(0);
      } catch {
        /* aborted */
      } finally {
        setBusy(false);
      }
    }, 120);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, open]);

  // Keep active item visible
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function go(r: Result) {
    setOpen(false);
    router.push(r.href);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results[active]) go(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  if (!open) return null;

  // Group results preserving rank order
  const groups: Array<{ type: string; items: Result[] }> = [];
  for (const type of ORDER) {
    const items = results.filter((r) => r.type === type);
    if (items.length) groups.push({ type, items });
  }
  let idx = -1;

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-ink-950/40 p-4 pt-[10vh] backdrop-blur-sm">
      <div className="absolute inset-0" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop">
        {/* Input */}
        <div className="flex items-center gap-3 border-b border-ink-100 px-4">
          <Search size={17} className="shrink-0 text-brand-600" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="Search products, barcodes, invoices, customers, pages…"
            className="w-full bg-transparent py-4 text-sm text-ink-900 outline-none placeholder:text-ink-400"
            autoComplete="off"
          />
          {busy ? <Loader2 size={15} className="animate-spin text-ink-400" /> : null}
          <kbd className="hidden rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[10px] font-bold text-ink-400 sm:block">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[55vh] overflow-y-auto py-2">
          {!q.trim() ? (
            <div className="px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-widest text-ink-400">Quick actions</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {['/dashboard', '/pos', '/invoices/new', '/purchases/ocr', '/expenses', '/invoice-design'].map((h) => (
                  <button
                    key={h}
                    onClick={() => {
                      setOpen(false);
                      router.push(h);
                    }}
                    className="rounded-full border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-600 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                  >
                    {h.replace(/^\//, '').replace(/-/g, ' ')}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-ink-400">
                Type to search with <strong>BM25 ranking</strong> across your books — try a barcode, SKU or invoice number.
              </p>
            </div>
          ) : !groups.length ? (
            <p className="px-4 py-8 text-center text-sm text-ink-400">No matches for “{q}”.</p>
          ) : (
            groups.map((g) => {
              const meta = TYPE_META[g.type] || TYPE_META.page;
              const Icon = meta.icon;
              return (
                <div key={g.type} className="mb-1">
                  <p className="px-4 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-ink-400">
                    {meta.label}
                  </p>
                  {g.items.map((r) => {
                    idx += 1;
                    const myIdx = idx;
                    const RIcon = (TYPE_META[r.type] || TYPE_META.page).icon;
                    return (
                      <button
                        key={`${r.type}:${r.id}`}
                        data-idx={myIdx}
                        onMouseEnter={() => setActive(myIdx)}
                        onClick={() => go(r)}
                        className={`flex w-full items-center gap-3 px-4 py-2.5 text-left ${
                          active === myIdx ? 'bg-brand-50' : ''
                        }`}
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            active === myIdx ? 'bg-brand-100 text-brand-700' : 'bg-ink-100 text-ink-500'
                          }`}
                        >
                          <RIcon size={14} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink-900">{r.title}</span>
                          <span className="block truncate text-xs text-ink-500">{r.subtitle}</span>
                        </span>
                        {active === myIdx ? <CornerDownLeft size={14} className="text-brand-600" /> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-ink-100 bg-ink-50/60 px-4 py-2 text-[10px] font-medium text-ink-400">
          <span className="flex items-center gap-2">
            <span className="flex items-center gap-0.5"><ArrowUp size={11} /><ArrowDown size={11} /></span> navigate
            <span className="flex items-center gap-1">↵ open</span>
          </span>
          <span>BM25 search · Ctrl/⌘ + K</span>
        </div>
      </div>
    </div>
  );
}
