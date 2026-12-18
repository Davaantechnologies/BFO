'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Field } from '@/components/ui';
import { useToast } from '@/components/toast';
import { Check, ImagePlus, Package, ReceiptText, Store } from 'lucide-react';

type Initial = {
  name: string;
  phone: string;
  website: string;
  logoUrl: string;
  invoicePrefix: string;
  bankName: string;
  bankAccount: string;
  bankIfsc: string;
};

const STEPS = [
  { key: 'business', title: 'Business profile', icon: Store, blurb: 'Logo, contact details and identity on every bill.' },
  { key: 'invoice', title: 'Invoice defaults', icon: ReceiptText, blurb: 'Prefix and bank details printed on your invoices.' },
  { key: 'product', title: 'First product', icon: Package, blurb: 'Add one product now, or skip and do it later.' },
];

async function patch(body: Record<string, unknown>) {
  const res = await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not save');
  return data;
}

export function OnboardingWizard({ initial }: { initial: Initial }) {
  const router = useRouter();
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  const [business, setBusiness] = useState({ name: initial.name, phone: initial.phone, website: initial.website });
  const [logo, setLogo] = useState(initial.logoUrl);
  const [invoice, setInvoice] = useState({
    invoicePrefix: initial.invoicePrefix,
    bankName: initial.bankName,
    bankAccount: initial.bankAccount,
    bankIfsc: initial.bankIfsc,
  });
  const [product, setProduct] = useState({ name: '', price: '', gst: '18' });

  function onLogoFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 6_500_000) {
      toast('error', 'Logo too large (max ~6MB)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  async function finish(withProduct: boolean) {
    setBusy(true);
    try {
      if (withProduct && product.name.trim()) {
        const sku =
          product.name
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 8) || 'ITEM';
        const res = await fetch('/api/products', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: product.name.trim(),
            sku: sku + Math.floor(Math.random() * 90 + 10),
            sale_price: Number(product.price) || 0,
            gst_rate: Number(product.gst) || 0,
          }),
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || 'Could not add product');
        }
      }
      await patch({ onboarded_at: new Date().toISOString() });
      toast('success', 'Setup complete — welcome aboard!');
      router.push('/dashboard');
    } catch (e) {
      toast('error', (e as Error).message);
      setBusy(false);
    }
  }

  async function saveStep() {
    setBusy(true);
    try {
      if (step === 0) {
        await patch({ name: business.name, phone: business.phone, website: business.website, logo_url: logo || null });
      } else if (step === 1) {
        await patch({
          invoice_prefix: invoice.invoicePrefix,
          bank_name: invoice.bankName,
          bank_account: invoice.bankAccount,
          bank_ifsc: invoice.bankIfsc,
        });
      }
      setStep(step + 1);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const current = STEPS[step];

  return (
    <Card>
      {/* progress */}
      <div className="mb-5 flex items-center gap-2">
        {STEPS.map((s, i) => (
          <div key={s.key} className="flex flex-1 items-center gap-2">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                i < step ? 'bg-brand-600 text-white' : i === step ? 'bg-brand-50 text-brand-700 ring-2 ring-brand-600' : 'bg-ink-100 text-ink-400'
              }`}
            >
              {i < step ? <Check size={14} /> : i + 1}
            </div>
            {i < STEPS.length - 1 && <div className={`h-0.5 flex-1 ${i < step ? 'bg-brand-600' : 'bg-ink-100'}`} />}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <current.icon size={18} className="text-brand-600" />
        <h2 className="text-base font-semibold text-ink-800">{current.title}</h2>
      </div>
      <p className="mt-1 text-sm text-ink-500">{current.blurb}</p>

      <div className="mt-4 space-y-3">
        {step === 0 && (
          <>
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-ink-200 bg-ink-50">
                {logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logo} alt="Logo" className="h-full w-full object-contain p-1" />
                ) : (
                  <ImagePlus size={22} className="text-ink-300" />
                )}
              </div>
              <div>
                <label className="btn-secondary btn-sm cursor-pointer">
                  Upload logo
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => onLogoFile(e.target.files?.[0])} />
                </label>
                <p className="mt-1 text-xs text-ink-400">Shown on invoices and receipts (PNG/JPG, ~6MB max).</p>
              </div>
            </div>
            <Field label="Business name">
              <input className="input" value={business.name} onChange={(e) => setBusiness({ ...business, name: e.target.value })} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone">
                <input className="input" value={business.phone} onChange={(e) => setBusiness({ ...business, phone: e.target.value })} />
              </Field>
              <Field label="Website">
                <input className="input" placeholder="https://…" value={business.website} onChange={(e) => setBusiness({ ...business, website: e.target.value })} />
              </Field>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <Field label="Invoice number prefix">
              <input className="input" value={invoice.invoicePrefix} onChange={(e) => setInvoice({ ...invoice, invoicePrefix: e.target.value })} />
            </Field>
            <Field label="Bank name">
              <input className="input" placeholder="e.g. HDFC Bank" value={invoice.bankName} onChange={(e) => setInvoice({ ...invoice, bankName: e.target.value })} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Account number">
                <input className="input" value={invoice.bankAccount} onChange={(e) => setInvoice({ ...invoice, bankAccount: e.target.value })} />
              </Field>
              <Field label="IFSC">
                <input className="input uppercase" placeholder="HDFC0000123" value={invoice.bankIfsc} onChange={(e) => setInvoice({ ...invoice, bankIfsc: e.target.value })} />
              </Field>
            </div>
            <p className="text-xs text-ink-400">Printed on every invoice — you can change it later in Settings.</p>
          </>
        )}

        {step === 2 && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Product name">
                <input className="input" placeholder="e.g. Parle-G 100g" value={product.name} onChange={(e) => setProduct({ ...product, name: e.target.value })} />
              </Field>
              <Field label="Sale price (₹)">
                <input className="input" type="number" min={0} value={product.price} onChange={(e) => setProduct({ ...product, price: e.target.value })} />
              </Field>
            </div>
            <Field label="GST rate">
              <select className="input" value={product.gst} onChange={(e) => setProduct({ ...product, gst: e.target.value })}>
                {['0', '5', '12', '18', '28'].map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-xs text-ink-400">Optional — you can add the rest of your catalogue any time from Products.</p>
          </>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between border-t border-ink-100 pt-4">
        <button
          className="btn-ghost btn-sm"
          onClick={() => (step === 0 ? finish(false) : setStep(step - 1))}
          disabled={busy}
        >
          {step === 0 ? 'Skip for now' : 'Back'}
        </button>
        {step < STEPS.length - 1 ? (
          <button className="btn-primary btn-sm" onClick={saveStep} disabled={busy}>
            Continue
          </button>
        ) : (
          <button className="btn-primary btn-sm" onClick={() => finish(true)} disabled={busy}>
            {busy ? 'Saving…' : 'Finish setup'}
          </button>
        )}
      </div>
    </Card>
  );
}
