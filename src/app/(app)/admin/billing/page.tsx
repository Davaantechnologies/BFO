'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Card, Badge, Spinner, ErrorNote } from '@/components/ui';
import { useToast } from '@/components/toast';
import { CalendarPlus, Eraser } from 'lucide-react';

type OrgRow = {
  id: string;
  name: string;
  email: string | null;
  plan: string;
  status: string;
  trial_ends_at: string | null;
  created_at: string;
  members: number;
  invoices: number;
  billed: number;
  collected: number;
};

const money = (n: number) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const shortDate = (d: unknown) =>
  d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

type TrialCell = { label: string; tone: string };
function trialState(org: OrgRow): TrialCell {
  if (!org.trial_ends_at) return { label: 'No trial clock', tone: 'bg-ink-100 text-ink-500' };
  const ms = new Date(org.trial_ends_at).getTime() - Date.now();
  if (ms <= 0) {
    const days = Math.ceil(-ms / 86400000);
    return { label: `Expired ${days}d ago`, tone: 'bg-destructive/10 text-destructive' };
  }
  const days = Math.ceil(ms / 86400000);
  if (days <= 7) return { label: `${days}d left`, tone: 'bg-amber-100 text-amber-700' };
  return { label: `${days}d left`, tone: 'bg-emerald-50 text-emerald-700' };
}

const PLAN_TONE: Record<string, string> = {
  GO: 'bg-sky-50 text-sky-700',
  PLUS: 'bg-violet-50 text-violet-700',
  PRO: 'bg-brand-50 text-brand-700',
};

const FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'GO', label: 'GO' },
  { id: 'PLUS', label: 'PLUS' },
  { id: 'PRO', label: 'PRO' },
  { id: 'TRIAL', label: 'On trial' },
  { id: 'EXPIRED', label: 'Trial expired' },
  { id: 'SUSPENDED', label: 'Suspended' },
] as const;

export default function AdminBillingPage() {
  const { toast } = useToast();
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('ALL');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<string>('');

  const load = () => {
    fetch('/api/admin/orgs')
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : setOrgs(d.orgs)))
      .catch(() => setError('Could not load billing data'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => {
        const u = d.user || {};
        const envish = u.is_superadmin === 1;
        const r = String(u.platform_role || '').toUpperCase();
        setMyRole(envish ? 'ADMIN' : ['ADMIN', 'SUPPORT', 'BILLING'].includes(r) ? r : '');
      })
      .catch(() => setMyRole(''));
  }, []);

  const canBill = myRole === 'ADMIN' || myRole === 'BILLING';

  const filtered = useMemo(() => {
    const now = Date.now();
    return orgs.filter((o) => {
      if (filter === 'SUSPENDED' && o.status !== 'SUSPENDED') return false;
      if (filter === 'TRIAL' && !(o.trial_ends_at && new Date(o.trial_ends_at).getTime() > now)) return false;
      if (filter === 'EXPIRED' && !(o.trial_ends_at && new Date(o.trial_ends_at).getTime() <= now)) return false;
      if (['GO', 'PLUS', 'PRO'].includes(filter) && o.plan !== filter) return false;
      if (q && !`${o.name} ${o.email || ''} ${o.id}`.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
  }, [orgs, filter, q]);

  const totals = useMemo(() => {
    const rows = filtered;
    return {
      billed: rows.reduce((a, o) => a + Number(o.billed || 0), 0),
      collected: rows.reduce((a, o) => a + Number(o.collected || 0), 0),
      onTrial: rows.filter((o) => o.trial_ends_at && new Date(o.trial_ends_at).getTime() > Date.now()).length,
      expired: rows.filter((o) => o.trial_ends_at && new Date(o.trial_ends_at).getTime() <= Date.now()).length,
    };
  }, [filtered]);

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
      load();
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
        subtitle="Plans, trial runway and invoice collections across every workspace — with quick trial controls."
      />

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: 'Billed (visible rows)', value: money(totals.billed), sub: 'issued invoices' },
          { label: 'Collected', value: money(totals.collected), sub: 'payments received' },
          { label: 'On trial', value: String(totals.onTrial), sub: 'active trial clocks' },
          { label: 'Trials expired', value: String(totals.expired), sub: 'conversion runway' },
        ].map((c) => (
          <Card key={c.label}>
            <p className="text-sm font-medium text-ink-500">{c.label}</p>
            <p className="mt-2 text-2xl font-bold text-ink-900">{c.value}</p>
            <p className="mt-1 text-xs text-ink-400">{c.sub}</p>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <input
            type="search"
            placeholder="Search workspace…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="input w-full lg:max-w-xs"
          />
          <div className="flex flex-wrap gap-1 rounded-lg border border-ink-200 p-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filter === f.id ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-10">
            <Spinner label="Loading billing…" />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-200 text-left text-xs font-semibold uppercase tracking-wide text-ink-400">
                  <th className="py-2 pr-4">Workspace</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Trial</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4 text-right">Billed</th>
                  <th className="py-2 pr-4 text-right">Collected</th>
                  <th className="py-2 pr-4 text-right">Members</th>
                  <th className="py-2 text-right">Trial actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((o) => {
                  const t = trialState(o);
                  return (
                    <tr key={o.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/60">
                      <td className="py-2.5 pr-4">
                        <Link href={`/admin/organizations/${o.id}`} className="font-medium text-ink-800 hover:text-brand-600 hover:underline">
                          {o.name}
                        </Link>
                        <p className="text-xs text-ink-400">{o.email || '—'}</p>
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PLAN_TONE[o.plan] || 'bg-ink-100 text-ink-600'}`}>
                          {o.plan}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.tone}`}>{t.label}</span>
                        <p className="mt-0.5 text-[11px] text-ink-400">{shortDate(o.trial_ends_at)}</p>
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge tone={o.status === 'SUSPENDED' ? 'red' : 'green'}>{o.status}</Badge>
                      </td>
                      <td className="py-2.5 pr-4 text-right font-medium text-ink-700">{money(o.billed)}</td>
                      <td className="py-2.5 pr-4 text-right">
                        <span className={Number(o.collected) >= Number(o.billed) && Number(o.billed) > 0 ? 'font-semibold text-emerald-700' : 'text-ink-600'}>
                          {money(o.collected)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-right text-ink-500">{o.members}</td>
                      <td className="py-2.5 text-right">
                        {canBill ? (
                          <div className="flex justify-end gap-1.5">
                            <button
                              disabled={busyId === o.id}
                              onClick={() => patchTrial(o, { trialDays: 7 }, 'trial extended +7d')}
                              className="btn-ghost rounded-md p-1.5 text-ink-500 hover:text-brand-600 disabled:opacity-50"
                              title="Extend trial by 7 days"
                            >
                              <CalendarPlus size={15} />
                            </button>
                            <button
                              disabled={busyId === o.id}
                              onClick={() => patchTrial(o, { clearTrial: true }, 'trial clock cleared')}
                              className="btn-ghost rounded-md p-1.5 text-ink-500 hover:text-destructive disabled:opacity-50"
                              title="Clear trial limit (unlimited)"
                            >
                              <Eraser size={15} />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-ink-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!filtered.length && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-ink-400">
                      No workspaces match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="text-xs text-ink-400">
        Subscription payments (Razorpay) arrive with the payments milestone — until then, plan changes here are
        recorded entitlements, not captured money. Invoice collections above are actual customer payments.
      </p>
    </div>
  );
}
