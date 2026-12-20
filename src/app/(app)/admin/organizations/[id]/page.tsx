'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PageHeader, Card, Badge, Field, Spinner, ErrorNote } from '@/components/ui';
import { useToast } from '@/components/toast';
import {
  ArrowLeft, CalendarPlus, PauseCircle, PlayCircle, Plus, ShieldCheck, Trash2,
  Users, Wallet, Package, ReceiptText,
} from 'lucide-react';

type Detail = {
  org: Record<string, any>;
  members: Array<Record<string, any>>;
  invoices: Array<Record<string, any>>;
  activity: Array<Record<string, any>>;
  totals: { invoices: number; billed: number; collected: number };
};

const ROLES = ['OWNER', 'MANAGER', 'STAFF', 'ACCOUNTANT'];
const money = (n: number) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const shortDate = (d: unknown) => d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export default function AdminOrgDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [trialDays, setTrialDays] = useState('30');
  const [plan, setPlan] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState('STAFF');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch(`/api/admin/orgs/${id}`, { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok || d.error) throw new Error(d.error || 'Could not load workspace');
      setData(d);
      setPlan(String(d.org.plan || 'GO'));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  async function request(url: string, method: string, body: Record<string, unknown>) {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || 'Request failed');
    return d;
  }

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      toast('success', label);
      await load();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function addMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!memberEmail.trim()) return;
    await run('Member added to workspace', async () => {
      await request(`/api/admin/orgs/${id}`, 'POST', { email: memberEmail.trim(), role: memberRole });
      setMemberEmail('');
      setMemberRole('STAFF');
    });
  }

  const org = data?.org;
  const activeMembers = data?.members.filter((m) => m.status === 'ACTIVE') ?? [];
  const suspended = org?.status === 'SUSPENDED';

  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data || !org) return <Spinner label="Loading workspace details…" />;

  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/organizations" className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"><ArrowLeft size={14} /> All organizations</Link>
        <PageHeader
          title={String(org.name)}
          subtitle={`${String(org.legal_name || 'Client workspace')} · ${String(org.email || 'No contact email')} · created ${shortDate(org.created_at)}`}
          actions={<Badge tone={suspended ? 'red' : 'green'}>{suspended ? 'SUSPENDED' : 'ACTIVE'}</Badge>}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Members</p><p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">{activeMembers.length}</p><p className="mt-1 text-xs text-ink-400">Active tenant access</p></Card>
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Invoices issued</p><p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">{Number(data.totals.invoices || 0)}</p><p className="mt-1 text-xs text-ink-400">All invoice records</p></Card>
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Billed sales</p><p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">{money(data.totals.billed)}</p><p className="mt-1 text-xs text-ink-400">Excludes drafts and cancelled</p></Card>
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Collected against invoices</p><p className="mt-2 text-2xl font-bold tabular-nums text-emerald-700">{money(data.totals.collected)}</p><p className="mt-1 text-xs text-ink-400">Lifetime</p></Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="p-5">
          <h2 className="text-sm font-bold text-ink-800">Workspace controls</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-500">Archive access by suspending the tenant. This blocks writes but retains all business records; you can restore it later.</p>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-ink-200 p-3">
            <div><p className="text-sm font-semibold text-ink-800">Tenant access</p><p className="text-xs text-ink-400">{suspended ? 'Members cannot write to this workspace' : 'Workspace is operational'}</p></div>
            <button className={suspended ? 'btn-primary btn-sm' : 'btn-danger btn-sm'} disabled={busy} onClick={() => run(suspended ? 'Workspace restored' : 'Workspace archived (data retained)', () => request(`/api/admin/orgs/${id}`, 'PATCH', { status: suspended ? 'ACTIVE' : 'SUSPENDED' }))}>
              {suspended ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
              {suspended ? 'Restore' : 'Archive'}
            </button>
          </div>
          <div className="mt-3 rounded-xl border border-ink-200 p-3">
            <div className="flex items-center justify-between"><p className="text-sm font-semibold text-ink-800">Free trial</p><Badge tone={org.trial_ends_at && new Date(String(org.trial_ends_at)) < new Date() ? 'red' : 'blue'}>{org.trial_ends_at ? 'Configured' : 'No expiry'}</Badge></div>
            <p className="mt-1 text-xs text-ink-500">Ends {shortDate(org.trial_ends_at)}</p>
            <div className="mt-3 flex gap-2">
              <input className="input h-9 w-24" type="number" min="1" max="365" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
              <button className="btn-secondary btn-sm" disabled={busy} onClick={() => run('Trial extended', () => request(`/api/admin/orgs/${id}`, 'PATCH', { trialDays: Number(trialDays) || 30 }))}><CalendarPlus size={14} /> Extend</button>
              <button className="btn-ghost btn-sm" disabled={busy} onClick={() => run('Trial cleared', () => request(`/api/admin/orgs/${id}`, 'PATCH', { clearTrial: true }))}>Clear</button>
            </div>
          </div>
          <div className="mt-3 rounded-xl border border-ink-200 p-3">
            <p className="text-sm font-semibold text-ink-800">Plan</p>
            <div className="mt-2 flex gap-2">
              <select className="input h-9" value={plan} onChange={(e) => setPlan(e.target.value)}><option value="GO">GO</option><option value="PLUS">PLUS</option><option value="PRO">PRO</option></select>
              <button className="btn-secondary btn-sm" disabled={busy || plan === org.plan} onClick={() => run('Plan updated', () => request(`/api/admin/orgs/${id}`, 'PATCH', { plan }))}>Save plan</button>
            </div>
          </div>
        </Card>

        <Card className="p-5 xl:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="text-sm font-bold text-ink-800">People & tenant access</h2><p className="text-xs text-ink-400">{activeMembers.length} active member(s) · remove or adjust access without deleting account history</p></div>
            <Badge tone="blue"><Users size={12} /> {data.members.length} records</Badge>
          </div>
          <form onSubmit={addMember} className="mt-4 grid gap-2 rounded-xl bg-ink-50 p-3 sm:grid-cols-[1fr_160px_auto] sm:items-end">
            <Field label="Existing BFO account email" hint="The person must register before you can add them to this tenant.">
              <input className="input" type="email" value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} placeholder="teammate@business.com" required />
            </Field>
            <Field label="Tenant role">
              <select className="input" value={memberRole} onChange={(e) => setMemberRole(e.target.value)}>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</select>
            </Field>
            <button type="submit" className="btn-primary btn-sm h-10" disabled={busy || !memberEmail.trim()}><Plus size={14} /> Add member</button>
          </form>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="th">Account</th><th className="th">Role</th><th className="th">Membership</th><th className="th">Account status</th><th className="th text-right">Actions</th></tr></thead>
              <tbody>
                {data.members.map((m) => <tr key={String(m.id)} className="border-b border-ink-100 last:border-0">
                  <td className="td"><p className="flex items-center gap-1.5 font-semibold text-ink-800">{String(m.name)}{m.is_superadmin === 1 ? <ShieldCheck size={13} className="text-brand-600" /> : null}</p><p className="text-xs text-ink-400">{String(m.email)}</p></td>
                  <td className="td">
                    {m.status === 'ACTIVE' ? <select className="input min-w-[125px] py-1.5 text-xs" value={String(m.role)} disabled={busy} onChange={(e) => void run('Tenant role updated', () => request(`/api/admin/orgs/${id}`, 'PATCH', { memberAction: 'role', userId: m.id, role: e.target.value }))}>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</select> : <span className="text-xs text-ink-400">{String(m.role)}</span>}
                  </td>
                  <td className="td"><Badge tone={m.status === 'ACTIVE' ? 'green' : 'gray'}>{String(m.status)}</Badge></td>
                  <td className="td"><Badge tone={m.account_status === 'SUSPENDED' ? 'red' : 'green'}>{String(m.account_status)}</Badge></td>
                  <td className="td text-right">
                    {m.status === 'ACTIVE' ? <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={busy} onClick={() => { if (window.confirm(`Remove ${m.name} from ${org.name}? Their BFO account and historical records will be retained.`)) void run('Tenant access removed', () => request(`/api/admin/orgs/${id}`, 'PATCH', { memberAction: 'remove', userId: m.id })); }}><Trash2 size={13} /> Remove</button> : <span className="text-xs text-ink-300">No access</span>}
                  </td>
                </tr>)}
                {!data.members.length ? <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-400">No tenant members yet.</td></tr> : null}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-400">At least one active OWNER must remain on each workspace. Removing a member revokes only this tenant membership; it does not delete the person’s BFO account or other tenant access.</p>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 border-b border-ink-100 px-5 py-4"><ReceiptText size={16} className="text-brand-600" /><h2 className="text-sm font-bold text-ink-800">Recent invoices</h2></div>
          <div className="divide-y divide-ink-100">
            {data.invoices.map((i) => <div key={String(i.id)} className="flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-ink-800">{String(i.invoice_number)}</p><p className="text-xs text-ink-400">{String(i.customer_name || '—')} · {shortDate(i.invoice_date)}</p></div><div className="text-right"><p className="text-sm font-bold text-ink-900">{money(Number(i.grand_total))}</p><Badge tone={i.status === 'PAID' ? 'green' : i.status === 'CANCELLED' ? 'gray' : 'blue'}>{String(i.status)}</Badge></div></div>)}
            {!data.invoices.length ? <p className="px-5 py-8 text-center text-sm text-ink-400">No invoices yet.</p> : null}
          </div>
        </Card>
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 border-b border-ink-100 px-5 py-4"><ActivityIcon /><h2 className="text-sm font-bold text-ink-800">Workspace activity</h2></div>
          <div className="divide-y divide-ink-100">
            {data.activity.map((a, i) => <div key={i} className="flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-ink-800">{String(a.action).replace(/_/g, ' ')}</p><p className="text-xs text-ink-400">{String(a.user_name || 'System')} · {String(a.entity || 'event')}</p></div><span className="shrink-0 text-xs text-ink-400">{shortDate(a.created_at)}</span></div>)}
            {!data.activity.length ? <p className="px-5 py-8 text-center text-sm text-ink-400">No activity yet.</p> : null}
          </div>
        </Card>
      </div>
    </div>
  );
}

function ActivityIcon() {
  return <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><Activity size={14} /></span>;
}
