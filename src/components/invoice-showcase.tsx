import { Check, FileText, QrCode, Send, Sparkles } from 'lucide-react';

/**
 * Marketing showcase of a real BFO tax invoice — the same layout the product
 * prints, with realistic Maharashtra GST lines (CGST/SGST split).
 */
export function InvoiceShowcase() {
  const items = [
    { name: 'Basmati Rice — 5 kg', hsn: '1006', qty: 10, rate: 450, gst: 5 },
    { name: 'Toor Dal — 1 kg', hsn: '0713', qty: 5, rate: 160, gst: 5 },
    { name: 'Sunflower Oil — 1 L', hsn: '1512', qty: 6, rate: 145, gst: 5 },
  ];
  const sub = items.reduce((a, i) => a + i.qty * i.rate, 0); // 4500+800+870 = 6170
  const gst = Math.round((sub * 0.05 + Number.EPSILON) * 100) / 100; // 5% → 308.50
  const total = sub + gst;
  const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="grid items-center gap-10 lg:grid-cols-2">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          <FileText size={13} /> Invoice showcase
        </span>
        <h2 className="mt-4 text-3xl font-bold text-ink-900 sm:text-4xl">
          One click from items to a<br className="hidden sm:block" /> print-ready GST invoice
        </h2>
        <p className="mt-4 text-base leading-relaxed text-ink-600">
          Pick items, apply the right tax from place of supply, and BFO computes CGST/SGST, rounds totals and
          renders a compliant tax invoice — same on screen, PDF and thermal print.
        </p>
        <ul className="mt-6 space-y-3">
          {[
            ['Automatic tax split', 'CGST/SGST or IGST from place of supply — never hand-calculated.'],
            ['HSN-level rates', 'Per-line GST rates with HSN codes, exactly as the return needs them.'],
            ['Share in seconds', 'WhatsApp-ready PDF with payment QR and your bank details printed.'],
            ['AI-assisted entry', 'Supplier bills scanned with OCR — line items land in purchases for review.'],
          ].map(([t, b]) => (
            <li key={t} className="flex gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                <Check size={13} />
              </span>
              <div>
                <p className="text-sm font-bold text-ink-800">{t}</p>
                <p className="text-sm text-ink-500">{b}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* The invoice itself */}
      <div className="relative">
        <div className="absolute -inset-4 rounded-3xl bg-gradient-to-br from-brand-100 via-white to-violet-100 blur-xl" />
        <div className="relative overflow-hidden rounded-xl border border-ink-200 bg-white shadow-2xl">
          <div className="flex items-start justify-between border-b border-ink-200 bg-ink-950 px-6 py-4 text-white">
            <div>
              <p className="text-sm font-black uppercase tracking-wide">Sai Krupa Traders</p>
              <p className="text-[11px] text-ink-400">GSTIN 27ABCDE1234F1Z5 · Pune, Maharashtra</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-brand-400">Tax Invoice</p>
              <p className="text-xs font-bold">INV-2026-0142</p>
              <p className="text-[11px] text-ink-400">18 Dec 2026</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 border-b border-ink-100 px-6 py-3 text-xs">
            <div>
              <p className="font-semibold uppercase tracking-wide text-ink-400">Bill to</p>
              <p className="mt-0.5 font-bold text-ink-800">Ghar Ka Kirana Store</p>
              <p className="text-ink-500">Shivaji Nagar, Pune · 27</p>
            </div>
            <div className="text-right">
              <p className="font-semibold uppercase tracking-wide text-ink-400">Place of supply</p>
              <p className="mt-0.5 font-bold text-ink-800">Maharashtra (27)</p>
              <p className="text-ink-500">Payment: UPI / Cash</p>
            </div>
          </div>

          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-ink-200 bg-ink-50 text-left uppercase tracking-wide text-ink-400">
                <th className="px-6 py-2 font-semibold">Item</th>
                <th className="px-2 py-2 font-semibold">HSN</th>
                <th className="px-2 py-2 text-right font-semibold">Qty</th>
                <th className="px-2 py-2 text-right font-semibold">Rate</th>
                <th className="px-6 py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.name} className="border-b border-ink-100">
                  <td className="px-6 py-2.5">
                    <p className="font-semibold text-ink-800">{i.name}</p>
                    <p className="text-[10px] text-ink-400">GST {i.gst}%</p>
                  </td>
                  <td className="px-2 py-2.5 text-ink-500">{i.hsn}</td>
                  <td className="px-2 py-2.5 text-right text-ink-600">{i.qty}</td>
                  <td className="px-2 py-2.5 text-right text-ink-600">{inr(i.rate)}</td>
                  <td className="px-6 py-2.5 text-right font-semibold text-ink-800">{inr(i.qty * i.rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex items-end justify-between px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-ink-200 bg-ink-50 text-ink-400">
                <QrCode size={30} />
              </div>
              <div className="text-[11px] text-ink-500">
                <p className="font-semibold text-ink-700">HDFC0000123</p>
                <p>a/c 50100234567890 · saikrupa@upi</p>
                <p className="mt-0.5 flex items-center gap-1 text-brand-600">
                  <Sparkles size={11} /> Powered by Business Finance OS
                </p>
              </div>
            </div>
            <div className="w-48 space-y-1 text-xs">
              <div className="flex justify-between text-ink-500">
                <span>Taxable value</span>
                <span>{inr(sub)}</span>
              </div>
              <div className="flex justify-between text-ink-500">
                <span>CGST 2.5% + SGST 2.5%</span>
                <span>{inr(gst)}</span>
              </div>
              <div className="flex justify-between border-t border-ink-200 pt-1.5 text-sm font-black text-ink-900">
                <span>Grand total</span>
                <span>{inr(total)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 border-t border-ink-100 bg-brand-50/60 px-6 py-2 text-[11px] font-semibold text-brand-700">
            <Send size={12} /> Sent to customer on WhatsApp · PDF archived · posted to books automatically
          </div>
        </div>
      </div>
    </div>
  );
}
