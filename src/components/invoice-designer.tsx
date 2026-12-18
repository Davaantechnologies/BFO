'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Card, Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ReceiptDoc, RECEIPT_THEMES, type ReceiptConfig } from '@/components/receipt-doc';
import { Loader2, Upload, Trash2, Check, Image as ImageIcon } from 'lucide-react';

const SWATCHES = [
  { hex: '#f36f21', name: 'BFO Orange' },
  { hex: '#4f46e5', name: 'Indigo' },
  { hex: '#0e7490', name: 'Teal' },
  { hex: '#16835d', name: 'Green' },
  { hex: '#be123c', name: 'Rose' },
  { hex: '#111827', name: 'Ink' },
];

function readImage(file: File, maxBytes: number, cb: (dataUrl: string) => void) {
  if (file.size > maxBytes) {
    cb('');
    return;
  }
  const fr = new FileReader();
  fr.onload = () => cb(String(fr.result || ''));
  fr.readAsDataURL(file);
}

interface Props {
  org: Record<string, any>;
  invoice: Record<string, any>;
  items: Array<Record<string, any>>;
}

export function InvoiceDesigner({ org, invoice, items }: Props) {
  const { toast } = useToast();
  const [theme, setTheme] = useState<string>(org.receipt_theme || 'classic');
  const [config, setConfig] = useState<ReceiptConfig>(() => {
    try {
      return org.receipt_config ? JSON.parse(org.receipt_config) : {};
    } catch {
      return {};
    }
  });
  const [saving, setSaving] = useState(false);

  // Preview = liveReceiptDoc fed by a scratch org (no save until Save is hit)
  const previewOrg = {
    ...org,
    receipt_theme: theme,
    receipt_config: JSON.stringify(config),
  };

  function setCfg(patch: Partial<ReceiptConfig>) {
    setConfig((c) => ({ ...c, ...patch }));
  }

  function uploadBanner(key: 'banner_url' | 'banner_footer_url') {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/svg+xml';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      readImage(f, 400_000, (url) => {
        if (!url) {
          toast('error', 'Image too large — max 400 KB (PNG/JPG/WebP/SVG)');
          return;
        }
        setCfg({ [key]: url } as Partial<ReceiptConfig>);
        toast('success', 'Banner added — remember to Save');
      });
    };
    input.click();
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ receipt_theme: theme, receipt_config: config }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Save failed');
      toast('success', 'Invoice design saved — applies to prints & POS receipts');
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[400px_1fr]">
      {/* ============ Controls ============ */}
      <div className="space-y-4">
        <Card>
          <p className="label mb-2">Bill template</p>
          <div className="grid grid-cols-2 gap-2">
            {RECEIPT_THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                className={`rounded-xl border p-2 text-left transition-all ${
                  theme === t.id ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-400' : 'border-ink-200 hover:border-ink-300'
                }`}
              >
                {/* mini preview */}
                <div className="mb-1.5 h-12 overflow-hidden rounded-md border border-ink-100 bg-white">
                  {t.id === 'classic' ? (
                    <div className="h-4" style={{ background: `linear-gradient(135deg, ${config.accent || '#f36f21'}, ${config.accent || '#f36f21'}cc)` }} />
                  ) : t.id === 'minimal' ? (
                    <div className="flex h-full flex-col items-center justify-center gap-1">
                      <div className="h-1 w-8 bg-ink-300" />
                      <div className="h-1 w-12 bg-ink-100" />
                    </div>
                  ) : t.id === 'bold' ? (
                    <>
                      <div className="h-4 bg-ink-900" />
                      <div className="h-1" style={{ background: config.accent || '#f36f21' }} />
                    </>
                  ) : t.id === 'compact' ? (
                    <div className="space-y-1 p-1.5">
                      <div className="h-1 w-full bg-ink-100" />
                      <div className="h-1 w-3/4 bg-ink-100" />
                      <div className="h-1 w-5/6 bg-ink-100" />
                    </div>
                  ) : (
                    <div className="m-1 h-9 border-2" style={{ borderColor: config.accent || '#f36f21' }} />
                  )}
                </div>
                <p className="text-[11px] font-bold text-ink-900">{t.name}</p>
                <p className="line-clamp-2 text-[10px] leading-tight text-ink-400">{t.desc}</p>
                {theme === t.id ? (
                  <span className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-bold text-brand-700">
                    <Check size={10} /> Selected
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <p className="label mb-2">Accent colour</p>
          <div className="flex flex-wrap items-center gap-2">
            {SWATCHES.map((sw) => (
              <button
                key={sw.hex}
                title={sw.name}
                onClick={() => setCfg({ accent: sw.hex })}
                className={`h-8 w-8 rounded-full border-2 transition-transform hover:scale-110 ${
                  (config.accent || '#f36f21') === sw.hex ? 'border-ink-900 ring-2 ring-brand-400' : 'border-white shadow-card'
                }`}
                style={{ background: sw.hex }}
              />
            ))}
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink-200 px-2 py-1.5 text-[11px] font-bold text-ink-600 hover:bg-ink-50">
              <input
                type="color"
                value={config.accent || '#f36f21'}
                onChange={(e) => setCfg({ accent: e.target.value })}
                className="h-5 w-5 cursor-pointer rounded border-0 p-0"
              />
              Custom
            </label>
          </div>

          <p className="label mb-2 mt-4">Footer line</p>
          <input
            className="input py-2 text-sm"
            placeholder="Thank you for your business · Powered by BFO"
            value={config.footer || ''}
            onChange={(e) => setCfg({ footer: e.target.value })}
            maxLength={160}
          />

          <label className="mt-4 flex items-center justify-between gap-2 rounded-lg bg-ink-50 px-3 py-2.5">
            <span className="flex items-center gap-2 text-xs font-semibold text-ink-700">
              <ImageIcon size={14} className="text-brand-600" /> Show org logo on bills
            </span>
            <input
              type="checkbox"
              checked={config.show_logo !== false}
              onChange={(e) => setCfg({ show_logo: e.target.checked })}
              className="h-4 w-4 accent-[#f36f21]"
            />
          </label>
          <p className="mt-1.5 text-[10px] text-ink-400">
            Logo image is managed in{' '}
            <Link href="/settings" className="font-semibold text-brand-700 underline">
              Workspace settings
            </Link>
            .
          </p>
        </Card>

        <Card>
          <p className="label mb-2">Custom design banners (optional)</p>
          <p className="mb-3 text-[11px] leading-relaxed text-ink-500">
            Compatible image banners (PNG/JPG/WebP/SVG, ≤400 KB) shown at the top and bottom of every bill —
            your letterhead, logo strip or payment QR. Full custom HTML templates are intentionally not accepted
            so prints stay safe and print-consistent.
          </p>
          <div className="space-y-2">
            {(
              [
                ['banner_url', 'Header banner'],
                ['banner_footer_url', 'Footer banner'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-ink-200 px-3 py-2">
                {config[key] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={config[key]} alt="" className="h-9 max-w-[180px] rounded object-contain" />
                ) : (
                  <span className="text-[11px] text-ink-400">{label} — none</span>
                )}
                <span className="flex gap-1">
                  <button onClick={() => uploadBanner(key)} className="btn-ghost btn-sm">
                    <Upload size={13} /> {config[key] ? 'Replace' : 'Upload'}
                  </button>
                  {config[key] ? (
                    <button onClick={() => setCfg({ [key]: undefined } as Partial<ReceiptConfig>)} className="btn-ghost btn-sm text-rose-600">
                      <Trash2 size={13} />
                    </button>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <div className="sticky bottom-4 z-10">
          <button className="btn-primary w-full py-3" onClick={save} disabled={saving}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Save invoice design
          </button>
        </div>
      </div>

      {/* ============ Live preview ============ */}
      <div className="lg:sticky lg:top-20 lg:self-start">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="label">Live preview · {invoice.number}</p>
          <Badge tone="indigo">{RECEIPT_THEMES.find((t) => t.id === theme)?.name}</Badge>
        </div>
        <div className="overflow-hidden rounded-2xl border border-ink-200 bg-ink-50 p-3 sm:p-5">
          <div className="mx-auto max-w-2xl overflow-hidden rounded-lg bg-white shadow-pop">
            <ReceiptDoc invoice={invoice} items={items} org={previewOrg} variant="invoice" />
          </div>
          <p className="mt-3 text-center text-[10px] text-ink-400">
            Print view (Ctrl/⌘+P) uses exactly this design on invoices and POS receipts.
          </p>
        </div>
      </div>
    </div>
  );
}
