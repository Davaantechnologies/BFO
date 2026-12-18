'use client';

/**
 * Settings → Devices & Scanners (spec §12): guided USB setup, live input
 * test, scannable test labels, recommended scanner profile, compatibility
 * tiers and failure-state troubleshooting.
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import JsBarcode from 'jsbarcode';
import { Card, Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import {
  Usb,
  CheckCircle2,
  Circle,
  ScanLine,
  Camera,
  Printer,
  AlertTriangle,
  Keyboard,
  ExternalLink,
} from 'lucide-react';

interface SampleProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  stock: number;
}

interface Props {
  samples: SampleProduct[];
}

const STEPS = [
  'Open POS Billing and click the scan box (it shows “Ready to scan”).',
  'Connect the scanner to a USB port on the POS computer.',
  'Scan the BFO test label below — the value must appear in the test box.',
  'Press Enter on the scanner (Enter suffix) — the lookup test must run.',
  'Scan a real product label in POS — the item must be added to the bill.',
];

const PROFILE: Array<[string, string]> = [
  ['Interface', 'USB HID Keyboard / Keyboard Wedge'],
  ['Output', 'Decoded barcode text only'],
  ['Suffix', 'Enter / Return after every successful scan'],
  ['Prefix', 'None (unless a tested device profile requires one)'],
  ['Keyboard layout', 'Match the POS computer’s configured layout'],
  ['Enabled formats', 'EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, ITF, QR'],
  ['Feedback', 'Audible beep on successful read'],
];

const FAILURES: Array<[string, string]> = [
  ['No input received', 'Check the USB connection and that the scanner is in HID keyboard mode.'],
  ['Text received but no lookup', 'Check the Enter suffix is enabled and the product has this barcode mapped.'],
  ['Characters incorrect', 'Check the scanner keyboard layout / country configuration.'],
  ['Only some codes work', 'Confirm enabled symbologies —1D retail formats + QR must be on.'],
  ['Camera denied', 'Allow camera permission in the browser, or keep using HID/manual scanning.'],
];

export function ScannerSetup({ samples }: Props) {
  const { toast } = useToast();
  const [done, setDone] = useState<boolean[]>(() => STEPS.map(() => false));
  const [testValue, setTestValue] = useState('');
  const [inputSeenAt, setInputSeenAt] = useState<number | null>(null);
  const [lookup, setLookup] = useState<{ state: 'idle' | 'busy' | 'found' | 'missing' | 'error'; msg?: string; product?: SampleProduct }>({ state: 'idle' });
  const eanRef = useRef<SVGSVGElement>(null);
  const codeRef = useRef<SVGSVGElement>(null);
  const sampleBarcode = samples.find((s) => s.barcode)?.barcode || null;

  useEffect(() => {
    try {
      if (eanRef.current) {
        JsBarcode(eanRef.current, 'BFO-SCAN-TEST', {
          format: 'CODE128',
          width: 2,
          height: 70,
          fontSize: 14,
          margin: 8,
          background: '#ffffff',
        });
      }
      if (codeRef.current && sampleBarcode) {
        const isEan13 = /^\d{13}$/.test(sampleBarcode);
        JsBarcode(codeRef.current, sampleBarcode, {
          format: isEan13 ? 'EAN13' : 'CODE128',
          width: 2,
          height: 70,
          fontSize: 14,
          margin: 8,
          background: '#ffffff',
        });
      }
    } catch {
      /* label render is best-effort */
    }
  }, [sampleBarcode]);

  function onTestKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (inputSeenAt === null) setInputSeenAt(Date.now());
    if (e.key !== 'Enter') return;
    e.preventDefault();
    runLookup(testValue);
    setTestValue('');
  }

  async function runLookup(value: string) {
    const code = value.trim();
    if (!code) return;
    setLookup({ state: 'busy' });
    try {
      const res = await fetch(`/api/products/scan?code=${encodeURIComponent(code)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lookup failed');
      if (data.product) {
        setLookup({
          state: 'found',
          product: data.product,
          msg: `Matched by ${data.match} — ${data.product.name}`,
        });
        toast('success', `Scanner pipeline OK: ${data.product.name}`);
      } else {
        setLookup({ state: 'missing', msg: 'Input received and lookup ran — no product has this code yet.' });
      }
    } catch (e) {
      setLookup({ state: 'error', msg: (e as Error).message });
    }
  }

  return (
    <div className="space-y-5">
      {/* ===== Guided setup ===== */}
      <Card className="p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
          <Usb size={16} className="text-brand-600" /> Connect a USB scanner
        </h2>
        <ol className="mt-3 space-y-2">
          {STEPS.map((step, i) => (
            <li key={step}>
              <button
                onClick={() => setDone((d) => d.map((v, j) => (j === i ? !v : v)))}
                className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-ink-50"
              >
                {done[i] ? (
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                ) : (
                  <Circle size={16} className="mt-0.5 shrink-0 text-ink-300" />
                )}
                <span className={`text-sm ${done[i] ? 'text-ink-400 line-through' : 'text-ink-700'}`}>{step}</span>
              </button>
            </li>
          ))}
        </ol>
        {done.every(Boolean) ? (
          <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
            <CheckCircle2 size={13} className="mr-1 inline" /> Scanner ready — return to POS Billing.
          </p>
        ) : null}
      </Card>

      {/* ===== Live input test ===== */}
      <Card className="p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
          <ScanLine size={16} className="text-brand-600" /> Live input test
        </h2>
        <p className="mt-1 text-xs text-ink-500">
          Click the box, then scan or type a code and press Enter. Nothing is saved — this only verifies the pipeline.
        </p>
        <input
          autoFocus
          className="input mt-3 font-mono"
          placeholder="Scan into this box…"
          value={testValue}
          onChange={(e) => {
            setTestValue(e.target.value);
            if (inputSeenAt === null) setInputSeenAt(Date.now());
          }}
          onKeyDown={onTestKey}
          autoComplete="off"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {inputSeenAt ? (
            <Badge tone="green">Input received ✓</Badge>
          ) : (
            <Badge tone="amber">Waiting for first keystroke…</Badge>
          )}
          <button className="btn-secondary btn-sm" onClick={() => runLookup(testValue)} disabled={!testValue.trim()}>
            Run lookup test
          </button>
          <button
            className="btn-ghost btn-sm"
            onClick={() => {
              setTestValue('');
              setInputSeenAt(null);
              setLookup({ state: 'idle' });
            }}
          >
            Reset
          </button>
        </div>
        {lookup.state !== 'idle' ? (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
              lookup.state === 'found'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : lookup.state === 'busy'
                  ? 'border-ink-200 bg-ink-50 text-ink-600'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {lookup.state === 'busy' ? 'Looking up…' : lookup.msg}
            {lookup.state === 'found' && lookup.product ? (
              <span className="ml-1 font-bold">
                · {lookup.product.sku} · {Number(lookup.product.stock) > 0 ? `${lookup.product.stock} in stock` : 'out of stock'}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/pos" className="btn-primary btn-sm">
            <Keyboard size={14} /> Open POS to scan for real
          </Link>
          <Link href="/invoice-design" className="btn-secondary btn-sm">
            <Camera size={14} /> Camera scanning lives on POS
          </Link>
        </div>
      </Card>

      {/* ===== Test labels (the only print area on this page) ===== */}
      <div className="print-area rounded-2xl border border-ink-200 bg-white p-5">
        <div className="no-print mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-ink-900">Printable test labels</h2>
          <button className="btn-secondary btn-sm" onClick={() => window.print()}>
            <Printer size={14} /> Print labels
          </button>
        </div>
        <div className="flex flex-wrap items-start gap-6">
          <div className="text-center">
            <svg ref={eanRef} />
            <p className="text-[10px] text-ink-500">BFO pipeline test — scans to a fixed test value</p>
          </div>
          {sampleBarcode ? (
            <div className="text-center">
              <svg ref={codeRef} />
              <p className="text-[10px] text-ink-500">
                Real product: {samples.find((s) => s.barcode === sampleBarcode)?.name}
              </p>
            </div>
          ) : (
            <p className="text-xs text-ink-400">Add a barcode to a product to print a sample label.</p>
          )}
        </div>
      </div>

      {/* ===== Recommended profile ===== */}
      <Card className="p-5">
        <h2 className="text-sm font-bold text-ink-900">Recommended scanner profile</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] text-xs">
            <tbody>
              {PROFILE.map(([k, v]) => (
                <tr key={k} className="border-b border-ink-100 last:border-0">
                  <td className="py-2 pr-4 font-bold text-ink-700">{k}</td>
                  <td className="py-2 text-ink-600">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-ink-400">
          Configure this profile using the scanner’s own setup barcodes or vendor software — see the model guide.
        </p>
      </Card>

      {/* ===== Compatibility ===== */}
      <Card className="p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
          BFO Tested Scanner List <Badge tone="amber">Phase 0 — procurement pending</Badge>
        </h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {[
            ['BFO Tested', 'green', 'Exact model + configuration validated by BFO.'],
            ['HID Compatible', 'amber', 'Standard keyboard behaviour, baseline tests passed — full certification pending.'],
            ['Not Supported', 'red', 'Serial/proprietary modes or failed format tests.'],
          ].map(([tier, tone, desc]) => (
            <div key={tier} className="rounded-xl border border-ink-200 p-3">
              <Badge tone={tone as 'green' | 'amber' | 'red'}>{tier}</Badge>
              <p className="mt-1.5 text-[11px] leading-snug text-ink-500">{desc}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-xs">
            <thead>
              <tr className="border-b border-ink-200 bg-ink-50 text-left text-[10px] uppercase tracking-wide text-ink-500">
                <th className="th">Model</th>
                <th className="th">Tier</th>
                <th className="th">Formats tested</th>
                <th className="th">Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="td font-mono">TBD</td>
                <td className="td"><Badge tone="amber">Phase 0</Badge></td>
                <td className="td text-ink-500">EAN-13/8, UPC-A/E, Code 128/39, ITF, QR</td>
                <td className="td text-ink-500">Model, price and warranty published after hardware evaluation.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* ===== Troubleshooting ===== */}
      <Card className="p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
          <AlertTriangle size={16} className="text-amber-600" /> Troubleshooting
        </h2>
        <ul className="mt-3 space-y-2">
          {FAILURES.map(([state, fix]) => (
            <li key={state} className="rounded-lg bg-ink-50 px-3 py-2 text-xs">
              <span className="font-bold text-ink-800">{state}:</span>{' '}
              <span className="text-ink-600">{fix}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-ink-400">
          Camera needs HTTPS in production and stays local to the device — see{' '}
          <Link href="/pos" className="font-semibold text-brand-700 hover:underline">
            POS Billing <ExternalLink size={11} className="inline" />
          </Link>
          .
        </p>
      </Card>
    </div>
  );
}
