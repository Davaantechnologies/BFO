'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Building2, CalendarDays,
  CircleDollarSign, Clock3, RefreshCw, ShieldCheck, Users, Wallet,
} from 'lucide-react';
import { PageHeader, Card, StatCard, Badge, Spinner, ErrorNote } from '@/components/ui';
import { BarChart, Donut, ProgressBar } from '@/components/charts';
import { AdminCreateWorkspace } from '@/components/admin-create-workspace';

type Overview = {
  myRole: string;
  orgs: { total: number; active: number; suspended: number; byPlan: Record<string, number> };
  users: { total: number; active: number; suspended: number; active30d: number; new30d: number };
  trials: { active: number; expired: number; expiringSoon: number };
  revenue: {
    invoices: number; total: number; collected: number; monthBilled: number; yearBilled: number;
    monthCollectedAgainstInvoices: number; yearCollectedAgainstInvoices: number; subscriptionRevenueTracked: boolean;
  };
  signups: { d7: number; d30: number };
  activeByPlan: Record<string, number>;
  monthlyTrend: Array<{ period: string; label: string; billed: number; collected: number; invoices: number }>;
  recentOrgs: Array<Record<string, unknown>>;
  topWorkspaces: Array<Record<string, unknown>>;
  activity: Array<Record<string, unknown>>;
};

const money = (n: number) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const shortDate = (d: unknown) => d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—';

export default function AdminOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok || d.error) throw new Error(d.error || 'Could not load platform overview');
      setData(d);
    } catch (e) {
      setError((e as Error).message || 'Could not load platform overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const planTotal = useMemo(() => Object.values(data?.orgs.byPlan || {}).reduce((a, n) => a + Number(n), 0), [data]);
  const planSegments = useMemo(() => [
    { label: 'GO', value: Number(data?.orgs.byPlan?.GO || 0), color: '#94a3b8' },
    { label: 'PLUS', value: Number(data?.orgs.byPlan?.PLUS || 0), color: '#7c5cfc' },
    { label: 'PRO', value: Number(data?.orgs.byPlan?.PRO || 0), color: '#f36f21' },
  ].filter((x) => x.value > 0), [data]);

  if (loading && !data) return <Spinner label="Loading platform operations…" />;
  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return null;

  const cards = [
    { label: 'Active accounts', value: data.users.active.toLocaleString('en-IN'), sub: `${data.users.active30d} with valid sessions · ${data.users.new30d} new in 30d`, icon: <Users size={17} />, tone: 'brand' as const },
    { label: 'Active workspaces', value: data.orgs.active.toLocaleString('en-IN'), sub: `${data.orgs.suspended} suspended · ${data.orgs.total} total tenants`, icon: <Building2 size={17} />, tone: 'green' as const },
    { label: 'Monthly billed sales', value: money(data.revenue.monthBilled), sub: 'Tenant invoices issued this month', icon: <Wallet size={17} />, tone: 'default' as const },
    { label: 'Year-to-date billed sales', value: money(data.revenue.yearBilled), sub: 'Tenant invoices issued this year', icon: <CircleDollarSign size={17} />, tone: 'default' as const },
    { label: 'Collected against invoices', value: money(data.revenue.collected), sub: `${data.revenue.invoices} issued invoices · lifetime`, icon: <ArrowDownRight size={17} />, tone: 'green' as const },
    { label: 'Trials active', value: String(data.trials.active), sub: `${data.trials.expiringSoon} ending in 7 days · ${data.trials.expired} expired`, icon: <Clock3 size={17} />, tone: 'amber' as const },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Good evening, Platform Admin"
        subtitle="Your BFO command centre — workspace growth, user activity, tenant sales and platform operations."
        actions={
          <>
            {data.myRole === 'ADMIN' ? <AdminCreateWorkspace onCreated={load} /> : null}
            <button type="button" className="btn-secondary btn-sm" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
          </>
        }
      />

      <Card className="overflow-hidden border-ink-800 bg-ink-900 p-5 text-white sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand-300">
              <ShieldCheck size={15} /> BFO Platform control
            </div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">One view across every business.</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-300">
              Monitor tenants, manage access, understand platform-wide sales activity and keep an eye on trials and account health.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:min-w-[280px]">
            <Link href="/admin/organizations" className="rounded-xl border border-white/15 bg-white/5 p-3 transition hover:bg-white/10">
              <Building2 size={17} className="text-brand-300" />
              <p className="mt-2 text-sm font-semibold">Organizations</p>
              <p className="text-xs text-ink-300">Manage tenants</p>
            </Link>
            <Link href="/admin/users" className="rounded-xl border border-white/15 bg-white/5 p-3 transition hover:bg-white/10">
              <Users size={17} className="text-brand-300" />
              <p className="mt-2 text-sm font-semibold">Users</p>
              <p className="text-xs text-ink-300">Manage accounts</p>
            </Link>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-6">
        {cards.map((c) => <StatCard key={c.label} label={c.label} value={c.value} sub={c.sub} icon={c.icon} tone={c.tone} />)}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-ink-800">Tenant sales trend</h2>
              <p className="text-xs text-ink-400">Last 12 months · issued invoice totals across all workspaces</p>
            </div>
            <Badge tone="blue">Billed sales</Badge>
          </div>
          <BarChart
            data={data.monthlyTrend.map((m) => ({ label: m.label, value: m.billed, value2: m.collected }))}
            color="#f36f21"
            color2="#7c5cfc"
            height={210}
          />
          <div className="mt-3 flex flex-wrap gap-4 text-[11px] font-medium text-ink-500">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand-600" /> Invoiced</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#7c5cfc]" /> Paid against those invoices</span>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between gap-2">
            <div><h2 className="text-sm font-bold text-ink-800">Workspace mix</h2><p className="text-xs text-ink-400">Plan distribution · all tenants</p></div>
            <Link href="/admin/billing" className="text-xs font-semibold text-brand-600 hover:underline">Billing</Link>
          </div>
          <div className="mt-4">
            <Donut size={130} centerValue={String(planTotal)} centerLabel="workspaces" segments={planSegments} />
          </div>
          <div className="mt-4 space-y-3">
            {(['GO', 'PLUS', 'PRO'] as const).map((plan) => {
              const n = Number(data.orgs.byPlan[plan] || 0);
              const pct = data.orgs.total ? (n / data.orgs.total) * 100 : 0;
              return <div key={plan}>
                <div className="mb-1 flex justify-between text-xs"><span className="font-semibold text-ink-700">{plan}</span><span className="tabular-nums text-ink-500">{n} · {Math.round(pct)}%</span></div>
                <ProgressBar value={pct} tone={plan === 'PRO' ? 'brand' : plan === 'PLUS' ? 'green' : 'amber'} />
              </div>;
            })}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <div><h2 className="text-sm font-bold text-ink-800">Highest sales workspaces</h2><p className="text-xs text-ink-400">Current month · billed tenant sales</p></div>
            <Link href="/admin/organizations" className="text-xs font-semibold text-brand-600 hover:underline">All tenants <ArrowRight size={13} className="inline" /></Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="th">Workspace</th><th className="th">Plan</th><th className="th text-right">Invoices</th><th className="th text-right">Billed this month</th><th className="th"></th></tr></thead>
              <tbody>
                {data.topWorkspaces.map((o) => <tr key={String(o.id)} className="border-b border-ink-100 last:border-0 hover:bg-ink-50">
                  <td className="td"><p className="font-semibold text-ink-800">{String(o.name)}</p><Badge tone={o.status === 'SUSPENDED' ? 'red' : 'green'}>{String(o.status)}</Badge></td>
                  <td className="td"><Badge tone={o.plan === 'PRO' ? 'indigo' : o.plan === 'PLUS' ? 'violet' : 'gray'}>{String(o.plan)}</Badge></td>
                  <td className="td text-right tabular-nums">{Number(o.invoices || 0)}</td>
                  <td className="td text-right font-semibold tabular-nums">{money(Number(o.billed || 0))}</td>
                  <td className="td text-right"><Link href={`/admin/organizations/${o.id}`} className="text-xs font-semibold text-brand-600 hover:underline">Open</Link></td>
                </tr>)}
                {!data.topWorkspaces.length ? <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-400">No issued invoices this month.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold text-ink-800">Platform health</h2><Badge tone="green">Operational</Badge></div>
          <div className="space-y-4">
            <div><div className="mb-1 flex justify-between text-xs"><span className="text-ink-500">Active workspaces</span><strong>{data.orgs.active}</strong></div><ProgressBar value={data.orgs.total ? data.orgs.active / data.orgs.total * 100 : 0} tone="green" /></div>
            <div><div className="mb-1 flex justify-between text-xs"><span className="text-ink-500">Active user accounts</span><strong>{data.users.active}</strong></div><ProgressBar value={data.users.total ? data.users.active / data.users.total * 100 : 0} tone="brand" /></div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-ink-50 p-3"><p className="text-xs text-ink-500">Suspended tenants</p><p className="mt-1 text-xl font-bold text-ink-800">{data.orgs.suspended}</p></div>
              <div className="rounded-xl bg-ink-50 p-3"><p className="text-xs text-ink-500">Suspended users</p><p className="mt-1 text-xl font-bold text-ink-800">{data.users.suspended}</p></div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-800"><CalendarDays size={14} /> Trial watch</div>
              <p className="mt-1 text-sm font-bold text-amber-900">{data.trials.expiringSoon} workspace(s) ending soon</p>
              <p className="text-xs text-amber-800">{data.trials.expired} have expired · review conversion</p>
              <Link href="/admin/billing" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-900 hover:underline">Review trials <ArrowRight size={12} /></Link>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4"><div><h2 className="text-sm font-bold text-ink-800">Latest workspaces</h2><p className="text-xs text-ink-400">{data.signups.d7} signups this week · {data.signups.d30} in 30 days</p></div><Link href="/admin/organizations" className="text-xs font-semibold text-brand-600 hover:underline">View all</Link></div>
          <div className="divide-y divide-ink-100">
            {data.recentOrgs.map((o) => <Link key={String(o.id)} href={`/admin/organizations/${o.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-ink-50">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Building2 size={16} /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-ink-800">{String(o.name)}</span><span className="block truncate text-xs text-ink-400">{String(o.email || 'No contact email')} · {shortDate(o.created_at)}</span></span>
              <Badge tone={o.status === 'SUSPENDED' ? 'red' : 'green'}>{String(o.status)}</Badge>
            </Link>)}
            {!data.recentOrgs.length ? <p className="px-5 py-8 text-center text-sm text-ink-400">No workspaces yet.</p> : null}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4"><div><h2 className="text-sm font-bold text-ink-800">Platform activity</h2><p className="text-xs text-ink-400">Latest recorded workspace events</p></div><Activity size={16} className="text-ink-400" /></div>
          <div className="divide-y divide-ink-100">
            {data.activity.map((a, i) => <div key={i} className="flex items-start gap-3 px-5 py-3">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-500" />
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-ink-800">{String(a.action || 'Platform event').replace(/_/g, ' ')}</span><span className="block truncate text-xs text-ink-500">{String(a.user_name || 'System')} · {String(a.org_name || 'Platform')}</span></span>
              <span className="shrink-0 text-[11px] text-ink-400">{shortDate(a.created_at)}</span>
            </div>)}
            {!data.activity.length ? <p className="px-5 py-8 text-center text-sm text-ink-400">No activity has been recorded yet.</p> : null}
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-bold text-ink-800">Platform revenue clarity</h2><p className="mt-1 text-xs text-ink-500">The figures above are merchant invoice sales across tenants, not DAVAN/BFO subscription income.</p></div>
          <Badge tone="amber">Subscription payments not integrated</Badge>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ink-500">BFO subscription revenue should only be reported after verified gateway payments and subscription records exist. Until then, plan prices and trial states are not counted as cash revenue.</p>
      </Card>

      <div className="flex flex-wrap gap-2 no-print">
        <Link href="/admin/organizations" className="btn-secondary btn-sm"><Building2 size={14} /> Manage tenants <ArrowUpRight size={13} /></Link>
        <Link href="/admin/users" className="btn-secondary btn-sm"><Users size={14} /> Manage users <ArrowUpRight size={13} /></Link>
        <Link href="/admin/billing" className="btn-secondary btn-sm"><Wallet size={14} /> Billing & trials <ArrowUpRight size={13} /></Link>
        <Link href="/admin/team" className="btn-secondary btn-sm"><ShieldCheck size={14} /> Platform team <ArrowUpRight size={13} /></Link>
      </div>
    </div>
  );
}
