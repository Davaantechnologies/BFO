'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Card, Badge, Spinner, ErrorNote } from '@/components/ui';
import { ArrowRight, Building2, Search } from 'lucide-react';
import { AdminCreateWorkspace } from '@/components/admin-create-workspace';

type OrgRow = {
  id: string; name: string; email: string | null; plan: string; status: string;
  trial_ends_at: string | null; created_at: string; members: number; invoices: number;
  products: number; billed: number; collected: number;
};
const money = (n: number) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const shortDate = (d: unknown) => d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export default function AdminOrganizationsPage() {
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setError('');
    try {
      const res = await fetch('/api/admin/orgs', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok || d.error) throw new Error(d.error || 'Could not load organizations');
      setOrgs(d.orgs || []);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => orgs.filter((o) => {
    if (status && o.status !== status) return false;
    if (!q) return true;
    return `${o.name} ${o.email || ''} ${o.id}`.toLowerCase().includes(q.toLowerCase());
  }), [orgs, q, status]);

  const totals = useMemo(() => ({
    active: orgs.filter((o) => o.status === 'ACTIVE').length,
    suspended: orgs.filter((o) => o.status === 'SUSPENDED').length,
    members: orgs.reduce((sum, o) => sum + Number(o.members || 0), 0),
    billed: orgs.reduce((sum, o) => sum + Number(o.billed || 0), 0),
  }), [orgs]);

  return (
    <div className="space-y-5">
      <PageHeader title="Organizations" subtitle="Create and manage every client tenant, its owner, access, plan and business activity." actions={<AdminCreateWorkspace onCreated={load} />} />
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Total tenants</p><p className="mt-2 text-2xl font-bold">{orgs.length}</p></Card>
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Active tenants</p><p className="mt-2 text-2xl font-bold text-emerald-700">{totals.active}</p></Card>
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Suspended / archived</p><p className="mt-2 text-2xl font-bold text-rose-700">{totals.suspended}</p></Card>
        <Card className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Active memberships</p><p className="mt-2 text-2xl font-bold">{totals.members}</p></Card>
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input type="search" placeholder="Search workspace, owner or ID…" value={q} onChange={(e) => setQ(e.target.value)} className="input pl-9" /></div>
          <div className="flex gap-1 rounded-xl border border-ink-200 p-1">
            {[{ id: '', label: 'All' }, { id: 'ACTIVE', label: 'Active' }, { id: 'SUSPENDED', label: 'Suspended' }].map((f) => <button key={f.id} onClick={() => setStatus(f.id)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${status === f.id ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-50'}`}>{f.label}</button>)}
          </div>
        </div>
        {loading ? <Spinner label="Loading tenants…" /> : <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Workspace</th><th className="th">Plan</th><th className="th">Status</th><th className="th text-right">Users</th><th className="th text-right">Invoices</th><th className="th text-right">Lifetime billed</th><th className="th">Trial ends</th><th className="th"></th></tr></thead>
            <tbody>
              {filtered.map((o) => <tr key={o.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/60">
                <td className="td"><Link href={`/admin/organizations/${o.id}`} className="font-semibold text-ink-800 hover:text-brand-700">{o.name}</Link><p className="text-xs text-ink-400">{o.email || o.id}</p></td>
                <td className="td"><Badge tone={o.plan === 'PRO' ? 'indigo' : o.plan === 'PLUS' ? 'violet' : 'gray'}>{o.plan}</Badge></td>
                <td className="td"><Badge tone={o.status === 'SUSPENDED' ? 'red' : 'green'}>{o.status === 'SUSPENDED' ? 'ARCHIVED' : o.status}</Badge></td>
                <td className="td text-right tabular-nums">{o.members}</td>
                <td className="td text-right tabular-nums">{o.invoices}</td>
                <td className="td text-right font-semibold tabular-nums">{money(o.billed)}</td>
                <td className="td text-xs text-ink-500">{shortDate(o.trial_ends_at)}</td>
                <td className="td text-right"><Link href={`/admin/organizations/${o.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">Manage <ArrowRight size={13} /></Link></td>
              </tr>)}
              {!filtered.length ? <tr><td colSpan={8} className="py-10 text-center text-sm text-ink-400"><Building2 size={20} className="mx-auto mb-2" />No workspaces match this filter.</td></tr> : null}
            </tbody>
          </table>
        </div>}
        <div className="flex justify-between border-t border-ink-100 px-4 py-3 text-xs text-ink-400"><span>{filtered.length} of {orgs.length} workspace(s)</span><span>{money(totals.billed)} lifetime billed across tenants</span></div>
      </Card>
    </div>
  );
}
