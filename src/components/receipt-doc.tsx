/**
 * ReceiptDoc — the single printable bill renderer, theme-aware.
 * Themes: classic · minimal · bold · compact · elegant (Invoice Design page).
 * Used by the invoice detail print view and the POS receipt overlay.
 */
import { money, fmtDate } from '@/lib/format';
import { STATE_CODES } from '@/lib/gst';

export interface ReceiptConfig {
  accent?: string;
  footer?: string;
  show_logo?: boolean;
  banner_url?: string;
  banner_footer_url?: string;
}

export interface ReceiptTheme {
  id: string;
  name: string;
  desc: string;
}

export const RECEIPT_THEMES: ReceiptTheme[] = [
  { id: 'classic', name: 'Classic', desc: 'Brand gradient header — the default BFO look' },
  { id: 'minimal', name: 'Minimal', desc: 'Clean white, thin rules, quiet labels' },
  { id: 'bold', name: 'Bold', desc: 'Solid dark header with accent highlights' },
  { id: 'compact', name: 'Compact', desc: 'Dense thermal-style — great for 58/80mm' },
  { id: 'elegant', name: 'Elegant', desc: 'Double-border frame, refined spacing' },
];

const DEFAULT_ACCENT = '#f36f21';

function darken(hex: string): string {
  const m = hex.replace('#', '');
  if (m.length !== 6) return hex;
  const n = parseInt(m, 16);
  const r = Math.max(0, ((n >> 16) & 255) - 46);
  const g = Math.max(0, ((n >> 8) & 255) - 46);
  const b = Math.max(0, (n & 255) - 46);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

interface Props {
  invoice: Record<string, any>;
  items: Array<Record<string, any>>;
  org: Record<string, any>;
  variant?: 'invoice' | 'receipt';
}

export function ReceiptDoc({ invoice, items, org, variant = 'invoice' }: Props) {
  let config: ReceiptConfig = {};
  try {
    config = org.receipt_config ? JSON.parse(org.receipt_config) : {};
  } catch {
    config = {};
  }
  const theme = (org.receipt_theme || 'classic').toLowerCase();
  const accent = config.accent || DEFAULT_ACCENT;
  const showLogo = config.show_logo !== false && !!org.logo_url;
  const footer =
    config.footer || 'Thank you for your business · Powered by BFO Business Finance OS';
  const isReceipt = variant === 'receipt';
  const paid = Number(invoice.amount_paid || 0) >= Number(invoice.total || 0) - 0.01;

  const logo = showLogo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={org.logo_url} alt="" className="max-h-10 max-w-[140px] object-contain" />
  ) : null;

  const parties = (
    <div className={`grid gap-3 ${isReceipt ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
      <div className={isReceipt ? '' : 'sm:pr-4'}>
        <p className="text-[10px] font-bold uppercase tracking-widest opacity-60">From</p>
        <p className="text-sm font-bold">{org.name}</p>
        {org.address ? <p className="whitespace-pre-line text-[11px] leading-snug opacity-70">{org.address}</p> : null}
        <p className="mt-0.5 text-[11px] opacity-80">
          GSTIN <span className="font-mono font-semibold">{org.gstin || '—'}</span>
        </p>
        {!isReceipt && org.pan ? <p className="text-[11px] opacity-70">PAN <span className="font-mono">{org.pan}</span></p> : null}
        {!isReceipt && org.phone ? <p className="text-[11px] opacity-70">☎ {org.phone}</p> : null}
      </div>
      <div className={isReceipt ? 'text-right' : 'sm:text-right'}>
        <p className="text-[10px] font-bold uppercase tracking-widest opacity-60">Bill to</p>
        <p className="text-sm font-bold">{invoice.customer_name}</p>
        <p className="text-[11px] opacity-70">
          {STATE_CODES[invoice.pos_state_code] || invoice.pos_state_name || ''}
          {invoice.pos_state_code ? ` (${invoice.pos_state_code})` : ''}
        </p>
        <p className="text-[11px] opacity-80">
          GSTIN <span className="font-mono font-semibold">{invoice.customer_gstin || 'Unregistered (B2C)'}</span>
        </p>
        {!isReceipt ? (
          <p className="mt-0.5 text-[11px] opacity-70">
            Issue <strong>{fmtDate(invoice.issue_date)}</strong> · Due <strong>{fmtDate(invoice.due_date)}</strong>
          </p>
        ) : null}
      </div>
    </div>
  );

  const totals = (
    <dl className="space-y-1 text-xs">
      <div className="flex justify-between opacity-80">
        <dt>Taxable value</dt>
        <dd className="tabular-nums">{money(invoice.subtotal)}</dd>
      </div>
      {Number(invoice.discount_total) > 0 ? (
        <div className="flex justify-between opacity-80">
          <dt>Discount</dt>
          <dd className="tabular-nums">−{money(invoice.discount_total)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between opacity-80">
        <dt>GST (CGST+SGST / IGST)</dt>
        <dd className="tabular-nums">{money(invoice.tax_total)}</dd>
      </div>
      {Number(invoice.round_off) ? (
        <div className="flex justify-between opacity-80">
          <dt>Round-off</dt>
          <dd className="tabular-nums">{money(invoice.round_off)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between border-t-2 pt-1.5 text-sm font-black" style={{ borderColor: accent }}>
        <dt>Total</dt>
        <dd className="tabular-nums">{money(invoice.total)}</dd>
      </div>
      <div className="flex justify-between text-[11px] opacity-70">
        <dt>Paid ({invoice.payment_mode || '—'})</dt>
        <dd className="tabular-nums">{money(invoice.amount_paid)}</dd>
      </div>
      <div className="flex justify-between text-[11px] font-bold">
        <dt>Balance due</dt>
        <dd className="tabular-nums" style={{ color: paid ? '#16835d' : accent }}>
          {money(Math.max(0, Number(invoice.total) - Number(invoice.amount_paid)))}
        </dd>
      </div>
    </dl>
  );

  const itemsTable = isReceipt ? (
    <table className="w-full text-[11px]">
      <thead>
        <tr className="border-b border-dashed border-current/30 text-left opacity-60">
          <th className="py-1 font-bold">Item</th>
          <th className="py-1 text-right font-bold">Qty</th>
          <th className="py-1 text-right font-bold">Amt</th>
        </tr>
      </thead>
      <tbody>
        {items.map((it: any) => (
          <tr key={it.id} className="border-b border-dashed border-current/20 last:border-0">
            <td className="py-1 pr-2">{it.description}</td>
            <td className="py-1 text-right tabular-nums opacity-80">
              {it.qty} {it.unit}
            </td>
            <td className="py-1 text-right font-semibold tabular-nums">{money(it.line_total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <div className="overflow-x-auto">
    <table className="w-full min-w-[560px] text-xs">
      <thead>
        <tr
          className="text-[10px] uppercase tracking-wide"
          style={{ background: theme === 'bold' ? '#111827' : theme === 'classic' ? `${accent}14` : '#f5f6f8' , color: theme === 'bold' ? '#fff' : undefined }}
        >
          <th className="px-2 py-2 text-left font-bold">#</th>
          <th className="px-2 py-2 text-left font-bold">Description</th>
          <th className="px-2 py-2 text-left font-bold">HSN</th>
          <th className="px-2 py-2 text-right font-bold">Qty</th>
          <th className="px-2 py-2 text-right font-bold">Rate</th>
          <th className="px-2 py-2 text-right font-bold">Disc</th>
          <th className="px-2 py-2 text-right font-bold">GST</th>
          <th className="px-2 py-2 text-right font-bold">Amount</th>
        </tr>
      </thead>
      <tbody>
        {items.map((it: any, i: number) => (
          <tr key={it.id} className="border-b border-current/10 last:border-0">
            <td className="px-2 py-2 opacity-60">{i + 1}</td>
            <td className="px-2 py-2 font-medium">{it.description}</td>
            <td className="px-2 py-2 font-mono text-[11px] opacity-70">{it.hsn_code || '—'}</td>
            <td className="px-2 py-2 text-right tabular-nums">
              {it.qty} {it.unit}
            </td>
            <td className="px-2 py-2 text-right tabular-nums">{money(it.unit_price)}</td>
            <td className="px-2 py-2 text-right tabular-nums opacity-70">
              {Number(it.discount_pct) ? `${it.discount_pct}%` : '—'}
            </td>
            <td className="px-2 py-2 text-right tabular-nums opacity-70">{it.gst_rate}%</td>
            <td className="px-2 py-2 text-right font-semibold tabular-nums">{money(it.line_total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );

  // ---------- per-theme chrome ----------
  if (theme === 'compact') {
    return (
      <div className="bg-white px-4 py-3 font-mono text-[11px] leading-snug text-ink-900">
        {config.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_url} alt="" className="mb-2 h-12 w-full object-cover" />
        ) : null}
        <div className="flex items-start justify-between gap-2">
          <div>
            {logo}
            <p className="text-sm font-black">{org.name}</p>
            <p className="opacity-70">{org.gstin || ''}</p>
          </div>
          <div className="text-right">
            <p className="text-[9px] font-bold uppercase tracking-widest" style={{ color: accent }}>Tax Invoice</p>
            <p className="text-xs font-black">{invoice.number}</p>
            <p className="opacity-70">{fmtDate(invoice.issue_date)}</p>
          </div>
        </div>
        <div className="my-1.5 border-t border-dashed border-ink-300" />
        <p className="font-bold">{invoice.customer_name}</p>
        <p className="opacity-70">GSTIN {invoice.customer_gstin || 'Unregistered'}</p>
        <div className="my-1.5 border-t border-dashed border-ink-300" />
        {itemsTable}
        <div className="my-1.5 border-t border-dashed border-ink-300" />
        <div className="flex justify-between gap-4">
          <div className="flex-1">{totals}</div>
        </div>
        <div className="my-1.5 border-t border-dashed border-ink-300" />
        <p className="text-center text-[10px] opacity-70">{footer}</p>
        {config.banner_footer_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_footer_url} alt="" className="mt-2 h-10 w-full object-cover" />
        ) : null}
      </div>
    );
  }

  if (theme === 'minimal') {
    return (
      <div className="bg-white text-ink-900">
        {config.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_url} alt="" className="h-14 w-full object-cover" />
        ) : null}
        <div className="px-6 pt-6 text-center">
          {logo ? <div className="mb-2 flex justify-center">{logo}</div> : null}
          <p className="text-lg font-extrabold tracking-tight">{org.name}</p>
          <p className="mt-0.5 text-[11px] text-ink-500">{org.address ? org.address.replace(/\n/g, ' · ') : ''}</p>
          <p className="text-[11px] text-ink-500">GSTIN {org.gstin || '—'}</p>
          <div className="mx-auto mt-3 h-0.5 w-16" style={{ background: accent }} />
          <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.25em] text-ink-400">Tax Invoice</p>
          <p className="text-sm font-bold">{invoice.number}</p>
        </div>
        <div className="px-6 py-4">{parties}</div>
        <div className="px-6 pb-2">{itemsTable}</div>
        <div className="flex flex-col gap-4 px-6 py-4 sm:flex-row sm:justify-between">
          <div className="text-[11px] text-ink-500">
            {org.bank_name ? (
              <p>
                <strong>{org.bank_name}</strong> · A/C {org.bank_account || '—'} · IFSC {org.bank_ifsc || '—'}
              </p>
            ) : null}
            <p className="mt-1">{footer}</p>
            {config.banner_footer_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={config.banner_footer_url} alt="" className="mt-2 h-9 max-w-[220px] object-contain" />
            ) : null}
          </div>
          <div className="w-full sm:w-56">{totals}</div>
        </div>
      </div>
    );
  }

  if (theme === 'bold') {
    return (
      <div className="bg-white text-ink-900">
        <div className="bg-ink-900 px-6 py-5 text-white">
          {config.banner_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={config.banner_url} alt="" className="mb-3 h-12 w-full object-cover opacity-95" />
          ) : null}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {logo}
              <div>
                <p className="text-xl font-black leading-tight">{org.name}</p>
                <p className="text-[11px] text-ink-400">{org.legal_name || org.address || ''}</p>
              </div>
            </div>
            <div className="text-right">
              <span className="rounded px-2 py-1 text-[10px] font-black uppercase tracking-widest" style={{ background: accent, color: '#111827' }}>
                Tax Invoice
              </span>
              <p className="mt-1 text-lg font-black">{invoice.number}</p>
              <p className="text-[11px] text-ink-400">{fmtDate(invoice.issue_date)}</p>
            </div>
          </div>
        </div>
        <div className="border-b-4" style={{ borderColor: accent }} />
        <div className="px-6 py-5">{parties}</div>
        <div className="px-6">{itemsTable}</div>
        <div className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:justify-between">
          <div className="text-[11px] text-ink-500">
            {org.bank_name ? <p><strong>{org.bank_name}</strong> · {org.bank_account} · {org.bank_ifsc}</p> : null}
            <p className="mt-1">{footer}</p>
          </div>
          <div className="w-full sm:w-60">{totals}</div>
        </div>
      </div>
    );
  }

  if (theme === 'elegant') {
    return (
      <div className="bg-white p-1.5 text-ink-900">
        <div className="border-2 p-0.5" style={{ borderColor: accent }}>
          <div className="border border-current/20">
            {config.banner_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={config.banner_url} alt="" className="h-14 w-full object-cover" />
            ) : null}
            <div className="px-6 py-5 text-center">
              {logo ? <div className="mb-2 flex justify-center">{logo}</div> : null}
              <p className="font-serif text-xl font-bold tracking-wide">{org.name}</p>
              <p className="mt-0.5 text-[11px] uppercase tracking-[0.3em]" style={{ color: accent }}>
                Tax Invoice
              </p>
              <p className="mt-1 font-mono text-xs text-ink-500">{invoice.number} · {fmtDate(invoice.issue_date)}</p>
            </div>
            <div className="border-t border-dashed border-ink-200 px-6 py-4">{parties}</div>
            <div className="border-t border-dashed border-ink-200 px-6 py-3">{itemsTable}</div>
            <div className="flex flex-col gap-4 border-t border-dashed border-ink-200 px-6 py-4 sm:flex-row sm:justify-between">
              <div className="text-[11px] text-ink-500">
                {org.bank_name ? <p><strong>{org.bank_name}</strong> · A/C {org.bank_account}</p> : null}
                <p className="mt-1 italic">{footer}</p>
              </div>
              <div className="w-full sm:w-56">{totals}</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- classic (default) ----------
  return (
    <div className="bg-white text-ink-900">
      <div className="px-6 py-4 text-white" style={{ background: `linear-gradient(135deg, ${accent}, ${darken(accent)})` }}>
        {config.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_url} alt="" className="mb-3 h-12 w-full rounded object-cover" />
        ) : null}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {logo}
            <div>
              <p className="text-lg font-black leading-tight">{org.name}</p>
              <p className="text-[11px] opacity-80">{org.legal_name || org.address || ''}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-widest opacity-80">Tax Invoice</p>
            <p className="text-xl font-black">{invoice.number}</p>
            <p className="text-[11px] opacity-80">{fmtDate(invoice.issue_date)}</p>
          </div>
        </div>
      </div>
      <div className="px-6 py-5">{parties}</div>
      <div className="px-6">{itemsTable}</div>
      <div className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:justify-between">
        <div className="text-[11px] text-ink-500">
          {org.bank_name ? (
            <p><strong>{org.bank_name}</strong> · A/C {org.bank_account || '—'} · IFSC {org.bank_ifsc || '—'}</p>
          ) : null}
          <p className="mt-1">{footer}</p>
          {config.banner_footer_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={config.banner_footer_url} alt="" className="mt-2 h-9 max-w-[220px] object-contain" />
          ) : null}
        </div>
        <div className="w-full sm:w-60">{totals}</div>
      </div>
      <div className="border-t border-ink-100 px-6 py-3 text-center text-[10px] text-ink-400">
        {footer}
      </div>
    </div>
  );
}
