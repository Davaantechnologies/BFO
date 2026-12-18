'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Sparkles } from 'lucide-react';
import { PLANS_LIST, GST_NOTE } from '@/lib/pricing';

const money = (n: number) => '₹' + n.toLocaleString('en-IN');

/** Landing pricing with monthly/yearly toggle. */
export function PricingSection() {
  const [yearly, setYearly] = useState(true);

  return (
    <div>
      <div className="mt-8 flex flex-col items-center gap-4">
        <div className="flex items-center gap-3 text-sm font-medium text-ink-600">
          <span className={!yearly ? 'font-bold text-ink-900' : ''}>Monthly</span>
          <button
            onClick={() => setYearly(!yearly)}
            aria-label="Toggle yearly pricing"
            className={`relative h-7 w-12 rounded-full transition-colors ${yearly ? 'bg-brand-600' : 'bg-ink-300'}`}
          >
            <span
              className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${yearly ? 'left-6' : 'left-1'}`}
            />
          </button>
          <span className={yearly ? 'font-bold text-ink-900' : ''}>
            Yearly <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-700">2 months free</span>
          </span>
        </div>
        <p className="text-xs text-ink-400">{GST_NOTE}</p>
      </div>

      <div className="mt-10 grid gap-5 lg:grid-cols-3">
        {PLANS_LIST.map((plan) => {
          const price = yearly ? plan.yearly : plan.monthly;
          const perMonth = yearly ? Math.round(plan.yearly / 12) : plan.monthly;
          return (
            <div
              key={plan.code}
              className={`relative flex flex-col rounded-2xl border bg-white p-6 ${
                plan.popular ? 'border-brand-600 shadow-pop ring-1 ring-brand-600' : 'border-ink-200'
              }`}
            >
              {plan.popular ? (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-brand-600 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
                  Most popular
                </span>
              ) : null}
              <h3 className="text-lg font-black text-ink-900">{plan.name}</h3>
              <p className="mt-0.5 text-sm text-ink-500">{plan.tagline}</p>
              <p className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-black text-ink-900">{money(price)}</span>
                <span className="text-sm font-medium text-ink-400">/{yearly ? 'year' : 'month'}</span>
              </p>
              <p className="mt-1 text-xs text-ink-400">
                {money(perMonth)} / month{yearly ? ', billed yearly' : ''}
              </p>
              <ul className="mt-5 flex-1 space-y-2.5">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-ink-600">
                    <Check size={15} className="mt-0.5 shrink-0 text-brand-600" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/register"
                className={`mt-6 inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-3 text-sm font-bold transition-colors ${
                  plan.popular ? 'btn-primary' : 'btn-secondary'
                }`}
              >
                {plan.popular ? <Sparkles size={15} /> : null}
                Start 1-month free trial
              </Link>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-center text-sm text-ink-500">
        Full PLUS features during your trial · no card required ·{' '}
        <Link href="/register" className="font-semibold text-brand-600 underline-offset-2 hover:underline">
          start free
        </Link>
      </p>
    </div>
  );
}
