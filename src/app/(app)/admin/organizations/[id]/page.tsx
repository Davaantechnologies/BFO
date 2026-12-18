'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PageHeader, Card } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ArrowLeft, PauseCircle, PlayCircle, CalendarPlus, ShieldCheck } from 'lucide-react';

type Detail = {
  org: Record<string, unknown>;
  members: Array<Record<string, unknown>>;
  invoices: Array<Record<string, unknown>>;
  activity: Array<Record<string, unknown>>;
};

const money = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const shortDate = (d: unknown) => (d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

async function patch(url: string, body: Record<string, unknown>) {
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export default function AdminOrgDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [trialDays, setTrialDays] = useState('30');
  const [plan, setPlan] = useState('');

  const load = useCallback(() => {
    fetch(`/api/admin/orgs/${id}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else {
          setData(d);
          setPlan(String(d.org.plan || ''));
        }
      })
      .catch(() => setError('Could not load workspace'));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      toast('success', label);
      load();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <PageHeader title="Platform · Workspace" subtitle={error} />;
  if (!data) return <PageHeader title="Platform · Workspace" subtitle="Loading workspace…" />;

  const org = data.org;
  const suspended = org.status === 'SUSPENDED';

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin/organizations"
          className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
        >
          <ArrowLeft size={14} /> All organizations
        </Link>
        <PageHeader
          title={`Platform · ${String(org.name)}`}
          subtitle={`${String(org.legal_name || '')} · ${String(org.email || '')} · created ${shortDate(org.created_at)}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <h2 className="text-sm font-semibold text-ink-700">Platform controls</h2>
          <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between rounded-lg border border-ink-200 p-3">
              <div>
                <p className="text-sm font-medium text-ink-700">Workspace status</p>
                <p className="text-xs text-ink-400">{suspended ? 'All member writes are blocked' : 'Fully operational'}</p>
              </div>
              <button
                className={suspended ? 'btn-primary btn-sm' : 'btn-danger btn-sm'}
                disabled={busy}
                onClick={() =>
                  run(suspended ? 'Workspace reactivated' : 'Workspace suspended', () =>
                    patch(`/api/admin/orgs/${id}`, { status: suspended ? 'ACTIVE' : 'SUSPENDED' }),
                  )
                }
              >
                {suspended ? <PlayCircle size={14} className="inline -mt-0.5 mr-1" /> : <PauseCircle size={14} className="inline -mt-0.5 mr-1" />}
                {suspended ? 'Reactivate' : 'Suspend'}
              </button>
            </div>

            <div className="rounded-lg border border-ink-200 p-3">
              <p className="text-sm font-medium text-ink-700">Free trial</p>
              <p className="text-xs text-ink-400">
                Ends {shortDate(org.trial_ends_at)}
                {org.trial_ends_at && new Date(String(org.trial_ends_at)) < new Date() ? ' (expired)' : ''}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={trialDays}
                  onChange={(e) => setTrialDays(e.target.value)}
                  className="input h-9 w-20"
                />
                <button
                  className="btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => run('Trial extended', () => patch(`/api/admin/orgs/${id}`, { trialDays: Number(trialDays) || 30 }))}
                >
                  <CalendarPlus size={14} className="inline -mt-0.5 mr-1" />
                  Extend
                </button>
                <button
                  className="btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => run('Trial cleared (unlimited)', () => patch(`/api/admin/orgs/${id}`, { clearTrial: true }))}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-ink-200 p-3">
              <p className="text-sm font-medium text-ink-700">Plan</p>
              <div className="mt-2 flex items-center gap-2">
                <select value={plan} onChange={(e) => setPlan(e.target.value)} className="input h-9 flex-1">
                  <option value="GO">GO</option>
                  <option value="PLUS">PLUS</option>
                  <option value="PRO">PRO</option>
                </select>
                <button
                  className="btn-secondary btn-sm"
                  disabled={busy || !plan}
                  onClick={() => run('Plan updated', () => patch(`/api/admin/orgs/${id}`, { plan }))}
                >
                  Set plan
                </button>
              </div>
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-700">Members ({data.members.length})</h2>
            <span className="text-xs text-ink-400">Suspend blocks login and live sessions</span>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-200 text-left text-xs font-semibold uppercase tracking-wide text-ink-400">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2"> </th>
                </tr>
              </thead>
              <tbody>
                {data.members.map((m) => (
                  <tr key={String(m.id)} className="border-b border-ink-100 last:border-0">
                    <td className="py-2.5 pr-3 font-medium text-ink-800">
                      {String(m.name)}
                      {m.is_superadmin === 1 ? (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-600">
                          <ShieldCheck size={10} /> ADMIN
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-ink-500">{String(m.email)}</td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-600">{String(m.role)}</span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          m.status === 'SUSPENDED' ? 'bg-destructive/10 text-destructive' : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {String(m.status)}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        className={m.status === 'SUSPENDED' ? 'btn-secondary btn-sm' : 'btn-ghost btn-sm'}
                        disabled={busy}
                        onClick={() =>
                          run(m.status === 'SUSPENDED' ? 'User reactivated' : 'User suspended', () =>
                            patch(`/api/admin/users/${m.id}`, { status: m.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED' }),
                          )
                        }
                      >
                        {m.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="text-sm font-semibold text-ink-700">Recent invoices</h2>
          <div className="mt-3 space-y-2">
            {data.invoices.map((i) => (
              <div key={String(i.id)} className="flex items-center justify-between rounded-lg border border-ink-100 px-3 py-2 text-sm">
                <div>
                  <p className="font-medium text-ink-800">{String(i.invoice_number)}</p>
                  <p className="text-xs text-ink-400">
                    {String(i.customer_name || '—')} · {shortDate(i.invoice_date)}
                  </p>
                </div>
                <span className="font-semibold text-ink-700">{money(Number(i.grand_total))}</span>
              </div>
            ))}
            {!data.invoices.length && <p className="py-4 text-center text-sm text-ink-400">No invoices yet.</p>}
          </div>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold text-ink-700">Audit activity</h2>
          <div className="mt-3 space-y-2">
            {data.activity.map((a, idx) => (
              <div key={idx} className="flex items-center justify-between text-sm">
                <p className="text-ink-600">
                  <span className="font-semibold text-ink-800">{String(a.action)}</span> · {String(a.entity)}
                </p>
                <span className="text-xs text-ink-400">{shortDate(a.created_at)}</span>
              </div>
            ))}
            {!data.activity.length && <p className="py-4 text-center text-sm text-ink-400">No activity recorded.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}
