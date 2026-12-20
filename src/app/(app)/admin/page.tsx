'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Card } from '@/components/ui';
import { ArrowRight, Building2, Users, Receipt, Sparkles } from 'lucide-react';

type Overview = {
  orgs: { total: number; active: number; suspended: number; byPlan: Record<string, number> };
  users: { total: number; active: number; suspended: number };
  trials: { active: number; expired: number; expiringSoon: number };
  revenue: { invoices: number; total: number; collected: number };
  signups: { d7: number; d30: number };
  activeByPlan: Record<string, number>;
  recentOrgs: Array<Record<string, unknown>>;
};

// List prices (monthly) — MRR estimate until Razorpay real payments land.
const PLAN_PRICE: Record<string, number> = { GO: 349, PLUS: 749, PRO: 1499 };

const money = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const shortDate = (d: unknown) => (d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export default function AdminOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/overview')
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : setData(d)))
      .catch(() => setError('Could not load platform overview'));
  }, []);

  if (error) return <PageHeader title="Platform · Overview" subtitle={error} />;
  if (!data) return <PageHeader title="Platform · Overview" subtitle="Loading platform stats…" />;

  const mrr = Object.entries(data.activeByPlan || {}).reduce(
    (a, [plan, n]) => a + (PLAN_PRICE[plan] || 0) * Number(n || 0),
    0,
  );
  const cards = [
    { label: 'Organizations', value: String(data.orgs.total), sub: `${data.orgs.active} active · ${data.orgs.suspended} suspended`, icon: Building2 },
    { label: 'User accounts', value: String(data.users.total), sub: `${data.users.active} active · ${data.users.suspended} suspended`, icon: Users },
    { label: 'Trials running', value: String(data.trials.active), sub: `${data.trials.expiringSoon} end within 7 days · ${data.trials.expired} expired`, icon: Sparkles },
    { label: 'MRR estimate', value: money(mrr), sub: `${data.signups.d7} signup(s) this week · ${data.signups.d30} in 30d`, icon: Receipt },
    { label: 'Billed lifetime', value: money(data.revenue.total), sub: `${data.revenue.invoices} issued invoices`, icon: Receipt },
    { label: 'Collected', value: money(data.revenue.collected), sub: data.revenue.total > 0 ? `${Math.round((data.revenue.collected / data.revenue.total) * 100)}% of billed` : 'no invoices yet', icon: Receipt },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform · Overview"
        subtitle="Every client workspace, account and billing state across BFO — in one place."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label}>
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm font-medium text-ink-500">{c.label}</p>
                <p className="mt-2 text-3xl font-bold text-ink-900">{c.value}</p>
                <p className="mt-1 text-xs text-ink-400">{c.sub}</p>
              </div>
              <div className="rounded-lg bg-brand-50 p-2 text-brand-600">
                <c.icon size={20} />
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink-700">Plan distribution</h2>
          <span className="text-xs text-ink-400">Entitlements enforced server-side</span>
        </div>
        <div className="mt-3 flex gap-3">
          {['GO', 'PLUS', 'PRO'].map((plan) => {
            const n = data.orgs.byPlan[plan] ?? 0;
            const pct = data.orgs.total ? Math.round((n / data.orgs.total) * 100) : 0;
            return (
              <div key={plan} className="flex-1 rounded-lg border border-ink-200 p-3 text-center">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">{plan}</p>
                <p className="mt-1 text-2xl font-bold text-ink-900">{n}</p>
                <p className="text-[11px] text-ink-400">{pct}% of workspaces</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink-700">Trial funnel</h2>
          <Link href="/admin/billing" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
            Manage trials <ArrowRight size={14} />
          </Link>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {[
            { label: 'Active trials', n: data.trials.active, tone: 'text-emerald-700 bg-emerald-50' },
            { label: 'Ending in 7 days', n: data.trials.expiringSoon, tone: 'text-amber-700 bg-amber-50' },
            { label: 'Expired (convert!)', n: data.trials.expired, tone: 'text-destructive bg-destructive/10' },
          ].map((f) => (
            <div key={f.label} className={`rounded-lg p-3 text-center ${f.tone}`}>
              <p className="text-2xl font-bold">{f.n}</p>
              <p className="mt-0.5 text-xs font-semibold">{f.label}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink-700">Newest workspaces</h2>
          <Link href="/admin/organizations" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
            All organizations <ArrowRight size={14} />
          </Link>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-200 text-left text-xs font-semibold uppercase tracking-wide text-ink-400">
                <th className="py-2 pr-4">Workspace</th>
                <th className="py-2 pr-4">Plan</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Trial ends</th>
                <th className="py-2">Created</th>
              </tr>
            </thead>
            <tbody>
              {data.recentOrgs.map((o) => (
                <tr key={String(o.id)} className="border-b border-ink-100 last:border-0">
                  <td className="py-2.5 pr-4">
                    <Link href={`/admin/organizations/${o.id}`} className="font-medium text-ink-800 hover:text-brand-600 hover:underline">
                      {String(o.name)}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-600">{String(o.plan)}</span>
                  </td>
                  <td className="py-2.5 pr-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        o.status === 'SUSPENDED' ? 'bg-destructive/10 text-destructive' : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {String(o.status)}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 text-ink-500">{shortDate(o.trial_ends_at)}</td>
                  <td className="py-2.5 text-ink-500">{shortDate(o.created_at)}</td>
                </tr>
              ))}
              {!data.recentOrgs.length && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-ink-400">No workspaces yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
