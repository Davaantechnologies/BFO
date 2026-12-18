/**
 * ReceiptDoc — the single printable bill renderer, theme-aware.
 * Themes: classic · minimal · bold · compact · elegant · creative · corporate · gst · modern · plain · billbook · thermal.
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
  { id: 'creative', name: 'Creative', desc: 'Display “INVOICE” heading, geometric accents, dark totals card' },
  { id: 'corporate', name: 'Corporate', desc: 'Bordered grid with accent header row and corner shapes' },
  { id: 'gst', name: 'GST Pro', desc: 'Indian tax invoice: HSN table, amount in words, bank box' },
  { id: 'modern', name: 'Modern', desc: 'Accent table header, total bar, thank-you + contact strip' },
  { id: 'plain', name: 'Plain text', desc: 'No-frills dashed bill — thermal-printer friendly' },
  { id: 'billbook', name: 'Billbook', desc: 'Centered logo receipt with dashed separators' },
  { id: 'thermal', name: 'Token slip', desc: 'Compact token-style slip with key-value rows' },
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

/** Indian numbering words for GST bills: “Four Thousand Four Hundred Ninety Rupees Only”. */
function inrWords(amount: number): string {
  const n = Math.round(Math.abs(Number(amount) || 0));
  if (!n) return 'Zero Rupees Only';
  const a = ['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const b = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  const two = (x: number): string => (x < 20 ? a[x] : `${b[Math.floor(x / 10)]}${x % 10 ? ' ' + a[x % 10] : ''}`);
  const three = (x: number): string => (x >= 100 ? `${a[Math.floor(x / 100)]} Hundred${x % 100 ? ' ' + two(x % 100) : ''}` : two(x));
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  return `${parts.join(' ')} Rupees Only`;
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
          style={{
            background:
              theme === 'bold' || theme === 'creative'
                ? '#111827'
                : theme === 'classic'
                  ? `${accent}14`
                  : theme === 'corporate' || theme === 'modern'
                    ? accent
                    : '#f5f6f8',
            color: ['bold', 'creative', 'corporate', 'modern'].includes(theme) ? '#fff' : undefined,
          }}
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

// ---------- creative (bold display invoice) ----------
  if (theme === 'creative') {
    return (
      <div className="relative overflow-hidden bg-[#f7f6f3] text-ink-900">
        {config.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_url} alt="" className="h-14 w-full object-cover" />
        ) : null}
        {/* geometric accents */}
        <div className="pointer-events-none absolute right-4 top-3 flex items-start gap-2">
          <span className="block h-16 w-4 -skew-x-[22deg] bg-ink-900" />
          <span className="block h-20 w-7 -skew-x-[22deg]" style={{ background: accent }} />
          <span className="block h-12 w-4 -skew-x-[22deg] bg-white/80 ring-1 ring-ink-200" />
        </div>
        <div className="pointer-events-none absolute left-0 top-4 block h-10 w-24 -skew-x-[22deg]" style={{ background: accent, opacity: 0.9 }} />

        <div className="relative px-6 pb-2 pt-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-5xl font-black uppercase leading-none tracking-tighter">
                In<span style={{ color: accent }}>voice</span>
              </p>
              <p className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.35em] text-ink-400">Tax Invoice</p>
            </div>
            <div className="text-right">
              {logo ? <div className="mb-1 flex justify-end">{logo}</div> : null}
              <p className="text-sm font-black">{org.name}</p>
              <p className="mt-1 font-mono text-[11px] font-bold">{invoice.number}</p>
              <p className="text-[11px] text-ink-500">{fmtDate(invoice.issue_date)}</p>
            </div>
          </div>
        </div>

        <div className="relative mt-3 grid gap-4 px-6 sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-ink-500">Billed to</p>
            <p className="mt-1 text-sm font-bold">{invoice.customer_name}</p>
            <p className="text-[11px] text-ink-600">
              {STATE_CODES[invoice.pos_state_code] || invoice.pos_state_name || ''}
              {invoice.pos_state_code ? ` (${invoice.pos_state_code})` : ''}
            </p>
            <p className="text-[11px] text-ink-600">GSTIN {invoice.customer_gstin || 'Unregistered (B2C)'}</p>
            <p className="text-[11px] text-ink-500">Due {fmtDate(invoice.due_date)}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-[10px] font-black uppercase tracking-widest text-ink-500">From</p>
            <p className="mt-1 text-sm font-bold">{org.name}</p>
            <p className="text-[11px] text-ink-600">GSTIN {org.gstin || '—'}{org.pan ? ` · PAN ${org.pan}` : ''}</p>
            <p className="text-[11px] text-ink-600">{org.address ? org.address.replace(/\n/g, ' · ') : ''}</p>
          </div>
        </div>

        <div className="relative mt-4 px-6">{itemsTable}</div>

        <div className="relative mt-4 grid gap-4 px-6 pb-6 sm:grid-cols-[1fr_280px]">
          <div className="border border-ink-200 bg-white p-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-ink-500">Payment terms</p>
            {org.bank_name ? (
              <p className="mt-1.5 text-xs text-ink-700">
                <strong>{org.bank_name}</strong> · A/C {org.bank_account || '—'} · IFSC {org.bank_ifsc || '—'}
              </p>
            ) : null}
            <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
              {invoice.payment_mode ? `Tender: ${invoice.payment_mode}. ` : ''}{footer}
            </p>
          </div>
          <div className="bg-ink-900 p-4 text-white">
            <div className="flex justify-between text-xs opacity-80">
              <span>Subtotal</span><span className="tabular-nums">{money(invoice.subtotal)}</span>
            </div>
            <div className="mt-1 flex justify-between text-xs opacity-80">
              <span>GST</span><span className="tabular-nums">{money(invoice.tax_total)}</span>
            </div>
            {Number(invoice.discount_total) > 0 ? (
              <div className="mt-1 flex justify-between text-xs opacity-80">
                <span>Discount</span><span className="tabular-nums">−{money(invoice.discount_total)}</span>
              </div>
            ) : null}
            <div className="mt-2 border-t border-white/20 pt-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: accent }}>Total due</span>
                <span className="text-xl font-black tabular-nums">{money(invoice.total)}</span>
              </div>
              <div className="mt-1 flex justify-between text-[11px] opacity-70">
                <span>Paid ({invoice.payment_mode || '—'})</span>
                <span className="tabular-nums">{money(invoice.amount_paid)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- corporate (bordered grid, accent header) ----------
  if (theme === 'corporate') {
    return (
      <div className="relative overflow-hidden bg-white text-ink-900">
        {/* corner shapes */}
        <div className="pointer-events-none absolute left-0 top-0 h-8 w-32 -skew-x-[26deg] -translate-x-6" style={{ background: accent }} />
        <div className="pointer-events-none absolute left-0 top-9 h-6 w-24 -skew-x-[26deg] -translate-x-8 bg-ink-900" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-8 w-32 -skew-x-[26deg] translate-x-6" style={{ background: accent }} />
        <div className="pointer-events-none absolute bottom-9 right-0 h-6 w-24 -skew-x-[26deg] translate-x-8 bg-ink-900" />

        {config.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_url} alt="" className="h-14 w-full object-cover" />
        ) : null}

        <div className="relative flex flex-wrap items-start justify-between gap-4 px-8 pb-3 pt-12">
          <div className="flex items-center gap-3">
            {logo}
            <div>
              <p className="text-lg font-black leading-tight">{org.name}</p>
              <p className="text-[11px] text-ink-500">{org.legal_name || org.address || ''}</p>
            </div>
          </div>
          <p className="text-3xl font-black uppercase leading-none" style={{ color: accent }}>Invoice</p>
        </div>

        <div className="relative grid gap-4 px-8 py-4 sm:grid-cols-2">
          <div className="border border-ink-200 p-3">
            <p className="text-[10px] font-black uppercase tracking-widest" style={{ color: accent }}>Invoice to</p>
            <p className="mt-1 text-sm font-bold">{invoice.customer_name}</p>
            <p className="text-[11px] text-ink-600">{invoice.customer_gstin || 'Unregistered (B2C)'}</p>
            <p className="text-[11px] text-ink-600">
              {STATE_CODES[invoice.pos_state_code] || invoice.pos_state_name || ''} ({invoice.pos_state_code || '—'})
            </p>
          </div>
          <div className="grid grid-cols-2 self-start border border-ink-200 text-[11px]">
            {[
              ['Invoice no', invoice.number],
              ['Date', fmtDate(invoice.issue_date)],
              ['Due date', fmtDate(invoice.due_date)],
              ['Payment', invoice.payment_mode || '—'],
            ].map(([k, v]) => (
              <div key={k} className="border-b border-r border-ink-200 px-3 py-2 last:border-r-0 even:border-r-0">
                <p className="text-[9px] font-bold uppercase tracking-widest text-ink-400">{k}</p>
                <p className="font-bold text-ink-800">{v}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative px-8">{itemsTable}</div>

        <div className="relative mt-4 flex flex-col gap-4 px-8 pb-10 sm:flex-row sm:justify-between">
          <div className="text-[11px] text-ink-500">
            {org.bank_name ? (
              <p><strong>{org.bank_name}</strong> · A/C {org.bank_account || '—'} · IFSC {org.bank_ifsc || '—'}</p>
            ) : null}
            <p className="mt-1 max-w-xs">{footer}</p>
          </div>
          <div className="w-full sm:w-64">
            <div className="flex justify-between border-b border-ink-200 py-1.5 text-xs">
              <span className="text-ink-500">Subtotal</span><span className="tabular-nums">{money(invoice.subtotal)}</span>
            </div>
            <div className="flex justify-between border-b border-ink-200 py-1.5 text-xs">
              <span className="text-ink-500">GST</span><span className="tabular-nums">{money(invoice.tax_total)}</span>
            </div>
            <div className="mt-1 flex justify-between px-2 py-2 text-sm font-black text-white" style={{ background: accent }}>
              <span>Total</span><span className="tabular-nums">{money(invoice.total)}</span>
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-ink-500">
              <span>Paid ({invoice.payment_mode || '—'})</span><span className="tabular-nums">{money(invoice.amount_paid)}</span>
            </div>
          </div>
        </div>

        <div className="relative flex items-end justify-between gap-4 border-t border-ink-100 px-8 py-4">
          <p className="text-[10px] text-ink-400">Terms: goods once sold are accepted for return only per policy.</p>
          <div className="text-center">
            <div className="mb-1 h-8 w-40 border-b border-ink-400" />
            <p className="text-[10px] font-bold uppercase tracking-widest text-ink-500">Authorised signatory</p>
          </div>
        </div>
      </div>
    );
  }

  // ---------- gst (Indian tax invoice) ----------
  if (theme === 'gst') {
    const words = inrWords(invoice.total);
    const taxableOf = (it: any) =>
      Number(it.line_net) || Math.round(Number(it.qty) * Number(it.unit_price) * (1 - (Number(it.discount_pct) || 0) / 100) * 100) / 100;
    return (
      <div className="bg-white text-ink-900">
        {config.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_url} alt="" className="h-14 w-full object-cover" />
        ) : null}
        {/* company header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-ink-900 px-5 py-3">
          <div className="flex items-start gap-3">
            {logo}
            <div>
              <p className="text-lg font-black uppercase leading-tight">{org.name}</p>
              <p className="max-w-[280px] text-[10px] leading-snug text-ink-600">{org.address || ''}</p>
              <p className="text-[10px] font-semibold text-ink-700">
                GSTIN: <span className="font-mono">{org.gstin || '—'}</span>
                {org.pan ? <> · PAN: <span className="font-mono">{org.pan}</span></> : null}
              </p>
            </div>
          </div>
          <div className="text-right text-[10px] leading-relaxed text-ink-600">
            {org.phone ? <p>☎ {org.phone}</p> : null}
            {org.email ? <p>{org.email}</p> : null}
            {org.website ? <p>Web: {org.website}</p> : null}
          </div>
        </div>

        {/* title */}
        <div className="relative border-b border-ink-900 px-5 py-2">
          <p className="text-center text-sm font-black uppercase tracking-wider">Tax Invoice</p>
          <p className="absolute right-5 top-1/2 hidden -translate-y-1/2 text-[9px] font-bold uppercase text-ink-500 sm:block">
            Original for recipient
          </p>
        </div>

        {/* party + meta boxes */}
        <div className="grid border-b border-ink-900 sm:grid-cols-2">
          <div className="border-b border-ink-300 px-5 py-2.5 sm:border-b-0 sm:border-r">
            <p className="text-[9px] font-bold uppercase tracking-widest text-ink-500">Bill to</p>
            <p className="text-xs font-bold">{invoice.customer_name}</p>
            <p className="text-[10px] text-ink-600">GSTIN: <span className="font-mono">{invoice.customer_gstin || 'Unregistered'}</span></p>
            <p className="text-[10px] text-ink-600">
              State: {STATE_CODES[invoice.pos_state_code] || invoice.pos_state_name || ''} ({invoice.pos_state_code || '—'})
            </p>
          </div>
          <div className="grid grid-cols-2 text-[10px]">
            {[
              ['Invoice no', invoice.number],
              ['Date', fmtDate(invoice.issue_date)],
              ['Due date', fmtDate(invoice.due_date)],
              ['Place of supply', `${STATE_CODES[invoice.pos_state_code] || invoice.pos_state_name || ''} (${invoice.pos_state_code || '—'})`],
            ].map(([k, v]) => (
              <div key={k} className="border-b border-ink-300 px-3 py-1.5 odd:border-r">
                <p className="text-[8px] font-bold uppercase tracking-widest text-ink-400">{k}</p>
                <p className="font-bold text-ink-800">{v}</p>
              </div>
            ))}
          </div>
        </div>

        {/* HSN tax table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[11px]">
            <thead>
              <tr className="border-b border-ink-900 bg-ink-50 text-[9px] uppercase tracking-wide">
                <th className="border-r border-ink-300 px-2 py-2 text-left font-bold">Sr</th>
                <th className="border-r border-ink-300 px-2 py-2 text-left font-bold">Name of product / service</th>
                <th className="border-r border-ink-300 px-2 py-2 text-left font-bold">HSN/TAX</th>
                <th className="border-r border-ink-300 px-2 py-2 text-right font-bold">Qty</th>
                <th className="border-r border-ink-300 px-2 py-2 text-right font-bold">Rate</th>
                <th className="border-r border-ink-300 px-2 py-2 text-right font-bold">Taxable value</th>
                <th className="border-r border-ink-300 px-2 py-2 text-right font-bold">GST</th>
                <th className="px-2 py-2 text-right font-bold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it: any, i: number) => (
                <tr key={it.id} className="border-b border-ink-200">
                  <td className="border-r border-ink-200 px-2 py-2">{i + 1}</td>
                  <td className="border-r border-ink-200 px-2 py-2 font-medium">{it.description}</td>
                  <td className="border-r border-ink-200 px-2 py-2 font-mono text-[10px]">{it.hsn_code || '—'}</td>
                  <td className="border-r border-ink-200 px-2 py-2 text-right tabular-nums">{it.qty} {it.unit}</td>
                  <td className="border-r border-ink-200 px-2 py-2 text-right tabular-nums">{money(it.unit_price)}</td>
                  <td className="border-r border-ink-200 px-2 py-2 text-right tabular-nums">{money(taxableOf(it))}</td>
                  <td className="border-r border-ink-200 px-2 py-2 text-right tabular-nums">{it.gst_rate}%</td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums">{money(it.line_total)}</td>
                </tr>
              ))}
              <tr className="bg-ink-50 text-[10px] font-black uppercase">
                <td className="border-r border-ink-300 px-2 py-2" colSpan={3}>Total</td>
                <td className="border-r border-ink-300 px-2 py-2 text-right tabular-nums">
                  {items.reduce((s: number, it: any) => s + Number(it.qty || 0), 0)}
                </td>
                <td className="border-r border-ink-300 px-2 py-2" />
                <td className="border-r border-ink-300 px-2 py-2 text-right tabular-nums">{money(invoice.subtotal)}</td>
                <td className="border-r border-ink-300 px-2 py-2 text-right tabular-nums">{money(invoice.tax_total)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{money(Number(invoice.subtotal) + Number(invoice.tax_total))}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* words + summary */}
        <div className="grid border-t border-ink-900 sm:grid-cols-2">
          <div className="border-b border-ink-300 px-5 py-2.5 sm:border-b-0 sm:border-r">
            <p className="text-[9px] font-bold uppercase tracking-widest text-ink-500">Total amount in words</p>
            <p className="text-[11px] font-bold uppercase">{words}</p>
            {Number(invoice.round_off) ? (
              <p className="mt-1 text-[10px] text-ink-500">Round off: {money(invoice.round_off)}</p>
            ) : null}
          </div>
          <div className="px-5 py-2.5 text-[11px]">
            <div className="flex justify-between"><span className="text-ink-500">Taxable amount</span><span className="tabular-nums">{money(invoice.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-ink-500">CGST + SGST / IGST</span><span className="tabular-nums">{money(invoice.tax_total)}</span></div>
            <div className="mt-1 flex justify-between border-t border-ink-300 pt-1 font-black">
              <span>Total amount after tax</span><span className="tabular-nums">{money(invoice.total)}</span>
            </div>
            <div className="mt-0.5 flex justify-between text-[10px] text-ink-500">
              <span>Paid ({invoice.payment_mode || '—'})</span><span className="tabular-nums">{money(invoice.amount_paid)}</span>
            </div>
          </div>
        </div>

        {/* bank + computer-generated note */}
        <div className="grid border-t border-ink-900 sm:grid-cols-2">
          <div className="border-b border-ink-300 px-5 py-2.5 sm:border-b-0 sm:border-r">
            <p className="text-[9px] font-bold uppercase tracking-widest text-ink-500">Bank details</p>
            {org.bank_name ? (
              <p className="text-[11px] text-ink-700">
                <strong>{org.bank_name}</strong> · A/C {org.bank_account || '—'} · IFSC {org.bank_ifsc || '—'}
              </p>
            ) : (
              <p className="text-[11px] text-ink-500">Add bank details in Workspace settings.</p>
            )}
          </div>
          <div className="px-5 py-2.5 text-[10px] leading-relaxed text-ink-500">
            This is a computer-generated tax invoice. {footer}
            {config.banner_footer_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={config.banner_footer_url} alt="" className="mt-1.5 h-8 max-w-[180px] object-contain" />
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  // ---------- modern (accent table header + total bar + contact strip) ----------
  if (theme === 'modern') {
    return (
      <div className="relative overflow-hidden bg-white text-ink-900">
        <div className="pointer-events-none absolute right-0 top-0 h-16 w-40 -skew-x-[24deg] translate-x-10" style={{ background: accent }} />
        <div className="pointer-events-none absolute bottom-14 left-0 h-10 w-32 -skew-x-[24deg] -translate-x-10 bg-ink-900" />

        {config.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={config.banner_url} alt="" className="h-14 w-full object-cover" />
        ) : null}

        <div className="relative flex flex-wrap items-start justify-between gap-4 px-7 pb-3 pt-6">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 items-center justify-center border-2 p-1" style={{ borderColor: accent }}>
              {logo || <span className="text-lg font-black" style={{ color: accent }}>{org.name.slice(0, 1).toUpperCase()}</span>}
            </span>
            <div>
              <p className="text-lg font-black leading-tight">{org.name}</p>
              <p className="text-[11px] text-ink-500">{org.legal_name || org.address || ''}</p>
              <p className="text-[11px] text-ink-500">GSTIN {org.gstin || '—'}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-3xl font-black uppercase leading-none" style={{ color: accent }}>Invoice</p>
            <p className="mt-1 text-[11px] text-ink-500">No: <strong>{invoice.number}</strong></p>
            <p className="text-[11px] text-ink-500">Date: <strong>{fmtDate(invoice.issue_date)}</strong></p>
            <p className="text-[11px] text-ink-500">Due: <strong>{fmtDate(invoice.due_date)}</strong></p>
          </div>
        </div>

        <div className="relative px-7 py-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-ink-500">Invoice to</p>
          <p className="mt-0.5 text-sm font-black" style={{ color: accent }}>{invoice.customer_name}</p>
          <p className="text-[11px] text-ink-600">
            {STATE_CODES[invoice.pos_state_code] || invoice.pos_state_name || ''} ({invoice.pos_state_code || '—'}) · GSTIN {invoice.customer_gstin || 'Unregistered'}
          </p>
          {org.phone || org.email ? (
            <p className="text-[11px] text-ink-500">
              {[org.phone, org.email].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </div>

        <div className="relative px-7">{itemsTable}</div>

        <div className="relative mt-3 flex justify-end px-7">
          <div className="flex items-center gap-4 px-4 py-2 text-sm font-black text-white" style={{ background: accent }}>
            <span className="text-[10px] uppercase tracking-widest">Total</span>
            <span className="tabular-nums">{money(invoice.total)}</span>
          </div>
        </div>

        <div className="relative mt-3 grid gap-4 px-7 sm:grid-cols-2">
          <div>
            <p className="text-sm font-black" style={{ color: accent }}>Thank you for business with us!</p>
            <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-ink-500">{footer}</p>
            {org.bank_name ? (
              <p className="mt-2 text-[11px] text-ink-600">
                <strong>{org.bank_name}</strong> · A/C {org.bank_account || '—'} · IFSC {org.bank_ifsc || '—'}
              </p>
            ) : null}
          </div>
          <div className="text-[11px] text-ink-500 sm:text-right">
            <div className="flex justify-between sm:justify-end sm:gap-4"><span>Subtotal</span><span className="tabular-nums">{money(invoice.subtotal)}</span></div>
            <div className="flex justify-between sm:justify-end sm:gap-4"><span>GST</span><span className="tabular-nums">{money(invoice.tax_total)}</span></div>
            <div className="mt-1 flex justify-between font-black text-ink-900 sm:justify-end sm:gap-4"><span>Paid</span><span className="tabular-nums">{money(invoice.amount_paid)}</span></div>
            <div className="mt-2 border-t border-ink-200 pt-1.5">
              <span className="font-bold text-ink-700">Balance due: </span>
              <span className="font-black tabular-nums" style={{ color: paid ? '#16835d' : accent }}>
                {money(Math.max(0, Number(invoice.total) - Number(invoice.amount_paid)))}
              </span>
            </div>
          </div>
        </div>

        <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2 border-t-2 px-7 py-3 text-[10px] font-semibold" style={{ borderColor: accent, background: `${accent}0d` }}>
          <span>☎ {org.phone || '—'}</span>
          <span>{org.email || ''}</span>
          <span>{org.website || ''}</span>
          <span className="max-w-[45%] truncate">{org.address ? org.address.replace(/\n/g, ' · ') : ''}</span>
        </div>
      </div>
    );
  }

  // ---------- plain (dashed thermal bill) ----------
  if (theme === 'plain') {
    return (
      <div className="bg-white px-5 py-4 font-mono text-[11px] leading-relaxed text-ink-900">
        <div className="border-y border-dashed border-ink-400 py-2 text-center">
          {logo ? <div className="mb-1 flex justify-center">{logo}</div> : null}
          <p className="text-sm font-black uppercase tracking-wide">{org.name}</p>
          <p className="text-[10px]">{org.address ? org.address.replace(/\n/g, ' · ') : ''}</p>
          <p className="text-[10px]">PHONE: {org.phone || '—'} · GSTIN: {org.gstin || '—'}</p>
        </div>
        <div className="flex justify-between border-b border-dashed border-ink-400 py-1.5 text-[11px] font-bold">
          <span>Bill No: {invoice.number}</span>
          <span>Date: {fmtDate(invoice.issue_date)}</span>
        </div>
        <table className="w-full">
          <thead>
            <tr className="border-b border-dashed border-ink-400 text-left text-[10px] font-bold uppercase">
              <th className="py-1 pr-1">SN</th>
              <th className="py-1 pr-1">Item</th>
              <th className="py-1 pr-1 text-right">Qty</th>
              <th className="py-1 pr-1 text-right">Price</th>
              <th className="py-1 text-right">Amt</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it: any, i: number) => (
              <tr key={it.id} className="border-b border-dashed border-ink-300">
                <td className="py-1.5 pr-1">{i + 1}</td>
                <td className="py-1.5 pr-1">{it.description}</td>
                <td className="py-1.5 pr-1 text-right tabular-nums">{it.qty}</td>
                <td className="py-1.5 pr-1 text-right tabular-nums">{money(it.unit_price)}</td>
                <td className="py-1.5 text-right font-bold tabular-nums">{money(it.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-1.5 space-y-0.5 border-t border-dashed border-ink-400 pt-1.5 text-right">
          <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{money(invoice.subtotal)}</span></div>
          <div className="flex justify-between"><span>GST</span><span className="tabular-nums">{money(invoice.tax_total)}</span></div>
          <div className="flex justify-between font-black"><span>TOTAL</span><span className="tabular-nums">{money(invoice.total)}</span></div>
          <div className="flex justify-between text-[10px]">
            <span>PAID ({invoice.payment_mode || '—'})</span><span className="tabular-nums">{money(invoice.amount_paid)}</span>
          </div>
          <div className="flex justify-between text-[10px] font-bold">
            <span>BALANCE</span>
            <span className="tabular-nums">{money(Math.max(0, Number(invoice.total) - Number(invoice.amount_paid)))}</span>
          </div>
        </div>
        <p className="mt-2 border-t border-dashed border-ink-400 pt-1.5 text-center text-[10px]">{footer}</p>
      </div>
    );
  }

  // ---------- billbook (centered logo receipt) ----------
  if (theme === 'billbook') {
    return (
      <div className="bg-white px-5 py-4 text-ink-900">
        <div className="text-center">
          {logo ? <div className="mb-1.5 flex justify-center">{logo}</div> : null}
          <p className="text-xl font-black leading-tight">{org.name}</p>
          <p className="text-[11px] text-ink-600">{org.address ? org.address.replace(/\n/g, ' · ') : ''}</p>
          <p className="text-[11px] text-ink-600">{org.phone || ''}{org.phone && org.email ? ' · ' : ''}{org.email || ''}</p>
          <p className="text-[11px] font-bold">GSTIN: {org.gstin || '—'}</p>
        </div>
        <div className="my-2 border-t border-dashed border-ink-400" />
        <div className="flex justify-between text-xs font-bold">
          <span>Bill No #: {invoice.number}</span>
          <span>Date: {fmtDate(invoice.issue_date)}</span>
        </div>
        <div className="my-2 border-t border-dashed border-ink-400" />
        <table className="w-full text-xs">
          <tbody>
            {items.map((it: any, i: number) => (
              <tr key={it.id} className="border-b border-dashed border-ink-300">
                <td className="py-1.5 pr-2 font-bold">{i + 1}</td>
                <td className="py-1.5 pr-2">{it.description}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums text-ink-500">{it.qty} × {money(it.unit_price)}</td>
                <td className="py-1.5 text-right font-bold tabular-nums">{money(it.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 space-y-1 border-t border-dashed border-ink-400 pt-2 text-xs">
          <div className="flex justify-between"><span className="text-ink-500">Subtotal</span><span className="tabular-nums">{money(invoice.subtotal)}</span></div>
          <div className="flex justify-between"><span className="text-ink-500">GST</span><span className="tabular-nums">{money(invoice.tax_total)}</span></div>
          <div className="flex justify-between border-t border-ink-300 pt-1 text-sm font-black">
            <span>Total</span><span className="tabular-nums">{money(invoice.total)}</span>
          </div>
          <div className="flex justify-between text-[11px]">
            <span className="text-ink-500">Paid ({invoice.payment_mode || '—'})</span>
            <span className="tabular-nums">{money(invoice.amount_paid)}</span>
          </div>
        </div>
        <div className="mt-3 border-t border-dashed border-ink-400 pt-2 text-center text-[10px] text-ink-500">
          <p className="font-bold uppercase tracking-widest text-ink-700">{org.name}</p>
          <p className="mt-0.5">{footer}</p>
        </div>
      </div>
    );
  }

  // ---------- thermal (token slip) ----------
  if (theme === 'thermal') {
    return (
      <div className="mx-auto max-w-sm bg-white px-4 py-4 font-mono text-[11px] leading-relaxed text-ink-900">
        <div className="text-center">
          {logo ? <div className="mb-1 flex justify-center">{logo}</div> : null}
          <p className="text-base font-black uppercase tracking-wider">{org.name}</p>
          <p className="text-[10px]">{fmtDate(invoice.issue_date)} · {invoice.payment_mode || 'SALE'}</p>
        </div>
        <div className="my-2 border-t border-dashed border-ink-400" />
        <div className="border-2 border-dashed border-ink-500 px-3 py-2 text-center">
          <p className="text-[9px] font-bold uppercase tracking-widest text-ink-400">Invoice / Token</p>
          <p className="text-sm font-black tracking-wide">{invoice.number}</p>
        </div>
        <div className="mt-2 space-y-1">
          {[
            ['Customer', invoice.customer_name],
            ['GSTIN', invoice.customer_gstin || 'Unregistered'],
            ['Date', fmtDate(invoice.issue_date)],
            ['Status', paid ? 'PAID' : `DUE ${money(Math.max(0, Number(invoice.total) - Number(invoice.amount_paid)))}`],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-dashed border-ink-300 pb-1">
              <span className="text-ink-500">{k}</span>
              <span className="truncate font-bold">{v}</span>
            </div>
          ))}
        </div>
        <div className="mt-2 space-y-1">
          {items.map((it: any) => (
            <div key={it.id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{it.qty} × {it.description}</span>
              <span className="font-bold tabular-nums">{money(it.line_total)}</span>
            </div>
          ))}
        </div>
        <div className="mt-2 space-y-0.5 border-t border-dashed border-ink-400 pt-1.5">
          <div className="flex justify-between"><span>Taxable</span><span className="tabular-nums">{money(invoice.subtotal)}</span></div>
          <div className="flex justify-between"><span>Tax</span><span className="tabular-nums">{money(invoice.tax_total)}</span></div>
          <div className="flex justify-between border-t border-ink-400 pt-1 text-sm font-black">
            <span>TOTAL</span><span className="tabular-nums">{money(invoice.total)}</span>
          </div>
        </div>
        <div className="mt-3 text-center">
          <p className="text-[10px]">{footer}</p>
          <p className="mt-1 text-xs font-black uppercase tracking-[0.2em]">{org.name}</p>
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
