'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, Building2, CalendarClock, CalendarPlus, Eraser, RefreshCw,
  ReceiptText, Search, Users, Wallet, X,
} from 'lucide-react';
import { PageHeader, Card, StatCard, Badge, Spinner, ErrorNote, EmptyState } from '@/components/ui';
import { useToast } from '@/components/toast';

type OrgRow = {
  id: string; name: string; email: string | null; plan: string; status: string;
  trial_ends_at: string | null; created_at: string; members: number; invoices: number;
  billed: number; collected: number;
};

const money = (n: number) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const shortDate = (d: unknown) => d
  ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  : '—';

type TrialCell = { label: string; tone: string };
function trialState(org: OrgRow): TrialCell {
  if (!org.trial_ends_at) return { label: 'No trial clock', tone: 'bg-ink-100 text-ink-600' };
  const ms = new Date(org.trial_ends_at).getTime() - Date.now();
  if (ms <= 0) {
    const days = Math.ceil(-ms / 86400000);
    return { label: `Expired ${days}d ago`, tone: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200' };
  }
  const days = Math.ceil(ms / 86400000);
  if (days <= 7) return { label: `${days}d left`, tone: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200' };
  return { label: `${days}d left`, tone: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200' };
}

const PLAN_TONE: Record<string, string> = { GO: 'gray', PLUS: 'violet', PRO: 'indigo' };
const FILTERS = [
  { id: 'ALL', label: 'All workspaces' },
  { id: 'GO', label: 'GO' },
  { id: 'PLUS', label: 'PLUS' },
  { id: 'PRO', label: 'PRO' },
  { id: 'TRIAL', label: 'On trial' },
  { id: 'EXPIRED', label: 'Trial expired' },
  { id: 'SUSPENDED', label: 'Suspended' },
] as const;
type FilterId = (typeof FILTERS)[number]['id'];

export default function AdminBillingPage() {
  const { toast } = useToast();
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [filter, setFilter] = useState<FilterId>('ALL');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [myRole, setMyRole] = useState('');

  const load = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const res = await fetch('/api/admin/orgs', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || 'Could not load billing data');
      setOrgs(Array.isArray(data.orgs) ? data.orgs : []);
    } catch (e) {
      setError((e as Error).message || 'Could not load billing data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        const user = data.user || {};
        const role = String(user.platform_role || '').toUpperCase();
        setMyRole(user.is_superadmin === 1 ? 'ADMIN' : ['ADMIN', 'SUPPORT', 'BILLING'].includes(role) ? role : '');
      })
      .catch(() => setMyRole(''));
  }, [load]);

  const canBill = myRole === 'ADMIN' || myRole === 'BILLING';

  const filtered = useMemo(() => {
    const now = Date.now();
    const query = q.trim().toLowerCase();
    return orgs.filter((org) => {
      if (filter === 'SUSPENDED' && org.status !== 'SUSPENDED') return false;
      if (filter === 'TRIAL' && !(org.trial_ends_at && new Date(org.trial_ends_at).getTime() > now)) return false;
      if (filter === 'EXPIRED' && !(org.trial_ends_at && new Date(org.trial_ends_at).getTime() <= now)) return false;
      if (['GO', 'PLUS', 'PRO'].includes(filter) && org.plan !== filter) return false;
      if (query && !`${org.name} ${org.email || ''} ${org.id}`.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [orgs, filter, q]);

  const filterCounts = useMemo(() => {
    const now = Date.now();
    return {
      ALL: orgs.length,
      GO: orgs.filter((o) => o.plan === 'GO').length,
      PLUS: orgs.filter((o) => o.plan === 'PLUS').length,
      PRO: orgs.filter((o) => o.plan === 'PRO').length,
      TRIAL: orgs.filter((o) => o.trial_ends_at && new Date(o.trial_ends_at).getTime() > now).length,
      EXPIRED: orgs.filter((o) => o.trial_ends_at && new Date(o.trial_ends_at).getTime() <= now).length,
      SUSPENDED: orgs.filter((o) => o.status === 'SUSPENDED').length,
    };
  }, [orgs]);

  const totals = useMemo(() => {
    const now = Date.now();
    const soon = now + 7 * 86400000;
    return {
      billed: orgs.reduce((sum, org) => sum + Number(org.billed || 0), 0),
      collected: orgs.reduce((sum, org) => sum + Number(org.collected || 0), 0),
      onTrial: orgs.filter((org) => org.trial_ends_at && new Date(org.trial_ends_at).getTime() > now).length,
      expiringSoon: orgs.filter((org) => {
        const ends = org.trial_ends_at ? new Date(org.trial_ends_at).getTime() : 0;
        return ends > now && ends <= soon;
      }).length,
      expired: orgs.filter((org) => org.trial_ends_at && new Date(org.trial_ends_at).getTime() <= now).length,
    };
  }, [orgs]);

  async function patchTrial(org: OrgRow, body: Record<string, unknown>, label: string) {
    setBusyId(org.id);
    try {
      const res = await fetch(`/api/admin/orgs/${org.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      toast('success', `${org.name}: ${label}`);
      await load();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform · Billing & trials"
        subtitle="Plans, trial status and customer invoice collections across every BFO workspace."
        actions={
          <button type="button" className="btn-secondary btn-sm h-9" onClick={() => void load()} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      />

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tenant billed sales" value={money(totals.billed)} sub="Issued invoices · all workspaces" tone="brand" icon={<ReceiptText size={18} />} />
        <StatCard label="Payments recorded" value={money(totals.collected)} sub="Customer invoice payments · lifetime" tone="green" icon={<Wallet size={18} />} />
        <StatCard label="Active trials" value={String(totals.onTrial)} sub={`${totals.expiringSoon} ending within 7 days`} tone="amber" icon={<CalendarClock size={18} />} />
        <StatCard label="Expired trials" value={String(totals.expired)} sub="Need an extension or plan review" tone={totals.expired > 0 ? 'red' : 'default'} icon={<AlertTriangle size={18} />} />
      </div>

      <Card className="overflow-hidden p-0">
        <div className="border-b border-ink-100 bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <div className="min-w-0 flex-1">
              <label htmlFor="billing-workspace-search" className="label">Find a workspace</label>
              <div className="relative w-full max-w-xl">
                <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  id="billing-workspace-search"
                  type="search"
                  placeholder="Search by workspace, email or ID…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className="input h-11 pl-10 pr-10"
                />
                {q ? (
                  <button type="button" onClick={() => setQ('')} aria-label="Clear workspace search" title="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700">
                    <X size={15} />
                  </button>
                ) : null}
              </div>
            </div>

            <div className="min-w-0 xl:max-w-[760px]">
              <p className="label">Filter workspaces</p>
              <div className="flex max-w-full gap-1.5 overflow-x-auto pb-1">
                {FILTERS.map((item) => {
                  const active = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilter(item.id)}
                      className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                        active ? 'border-brand-500 bg-brand-50 text-brand-800 shadow-sm' : 'border-transparent bg-ink-50 text-ink-600 hover:border-ink-200 hover:bg-white'
                      }`}
                    >
                      {item.label}
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] tabular-nums ${active ? 'bg-white/80 text-brand-800' : 'bg-white text-ink-400'}`}>
                        {filterCounts[item.id]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-3">
            <p className="text-xs font-medium text-ink-500">
              Showing <span className="font-bold tabular-nums text-ink-800">{filtered.length}</span> of{' '}
              <span className="font-bold tabular-nums text-ink-800">{orgs.length}</span> workspaces
            </p>
            <p className="text-[11px] text-ink-400">Summary cards above always show platform-wide totals.</p>
          </div>
        </div>

        {loading ? (
          <div className="px-5 py-12"><Spinner label="Loading billing & trial data…" /></div>
        ) : filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] border-collapse text-sm">
              <thead className="bg-ink-50/80">
                <tr className="border-b border-ink-200 text-left text-[11px] font-bold uppercase tracking-wider text-ink-500">
                  <th className="px-5 py-3.5">Workspace</th>
                  <th className="px-4 py-3.5">Plan</th>
                  <th className="px-4 py-3.5">Trial status</th>
                  <th className="px-4 py-3.5">Workspace status</th>
                  <th className="px-4 py-3.5 text-right">Billed</th>
                  <th className="px-4 py-3.5 text-right">Collected</th>
                  <th className="px-4 py-3.5 text-right">Members</th>
                  <th className="px-5 py-3.5 text-right">Trial actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((org) => {
                  const trial = trialState(org);
                  return (
                    <tr key={org.id} className="border-b border-ink-100 last:border-0 transition-colors hover:bg-ink-50/70">
                      <td className="px-5 py-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
                            <Building2 size={16} />
                          </span>
                          <div className="min-w-0">
                            <Link href={`/admin/organizations/${org.id}`} className="block max-w-[280px] truncate font-semibold text-ink-800 transition hover:text-brand-700 hover:underline">
                              {org.name}
                            </Link>
                            <p className="mt-0.5 max-w-[280px] truncate text-xs text-ink-400">{org.email || 'No contact email'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4"><Badge tone={PLAN_TONE[org.plan] || 'gray'}>{org.plan}</Badge></td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${trial.tone}`}>{trial.label}</span>
                        <p className="mt-1 text-[11px] text-ink-400">{shortDate(org.trial_ends_at)}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4"><Badge tone={org.status === 'SUSPENDED' ? 'red' : 'green'}>{org.status}</Badge></td>
                      <td className="whitespace-nowrap px-4 py-4 text-right font-semibold tabular-nums text-ink-800">{money(Number(org.billed || 0))}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums text-ink-600">{money(Number(org.collected || 0))}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums text-ink-600">
                        <span className="inline-flex items-center justify-end gap-1.5"><Users size={13} className="text-ink-400" />{Number(org.members || 0)}</span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-right">
                        {canBill ? (
                          <div className="flex justify-end gap-1.5">
                            <button type="button" disabled={busyId === org.id} onClick={() => void patchTrial(org, { trialDays: 7 }, 'trial extended by 7 days')} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ink-200 bg-white text-ink-500 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50" title="Extend trial by 7 days" aria-label={`Extend trial for ${org.name} by 7 days`}>
                              <CalendarPlus size={15} />
                            </button>
                            <button type="button" disabled={busyId === org.id} onClick={() => void patchTrial(org, { clearTrial: true }, 'trial clock cleared')} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ink-200 bg-white text-ink-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50" title="Clear trial clock" aria-label={`Clear trial for ${org.name}`}>
                              <Eraser size={15} />
                            </button>
                          </div>
                        ) : <span className="text-xs text-ink-300">No billing access</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 py-12">
            <EmptyState
              title={q || filter !== 'ALL' ? 'No matching workspaces' : 'No workspaces yet'}
              body={q || filter !== 'ALL' ? 'Try another search term or switch the workspace filter.' : 'New client workspaces will appear here once created.'}
              icon={<Building2 size={24} />}
            />
          </div>
        )}

        {!loading ? (
          <div className="flex flex-col gap-2 border-t border-ink-100 bg-ink-50/60 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-ink-500">{filtered.length} workspace(s) in this view</p>
            <p className="text-[11px] leading-relaxed text-ink-400">
              Tenant invoice collections are business payments—not DAVAN/BFO subscription revenue.
            </p>
          </div>
        ) : null}
      </Card>

      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
        <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-700" />
        <p className="text-xs leading-relaxed text-amber-900">
          BFO subscription payments (Razorpay) are not integrated yet. Plan changes here update tenant entitlements;
          the billed and collected figures represent customer invoices inside client workspaces.
        </p>
      </div>
    </div>
  );
}
