'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Card } from '@/components/ui';
import { ArrowRight } from 'lucide-react';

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
  products: number;
};

const shortDate = (d: unknown) => (d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export default function AdminOrganizationsPage() {
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/orgs')
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : setOrgs(d.orgs)))
      .catch(() => setError('Could not load organizations'));
  }, []);

  const filtered = useMemo(
    () =>
      orgs.filter((o) => {
        if (status && o.status !== status) return false;
        if (!q) return true;
        const hay = `${o.name} ${o.email || ''} ${o.id}`.toLowerCase();
        return hay.includes(q.toLowerCase());
      }),
    [orgs, q, status],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform · Organizations"
        subtitle="Every client workspace on BFO — credentials, billing state and activity, cross-tenant."
      />

      {error ? (
        <Card>
          <p className="text-sm text-destructive">{error}</p>
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="search"
            placeholder="Search by name, email or ID…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="input w-full sm:max-w-xs"
          />
          <div className="flex gap-1 rounded-lg border border-ink-200 p-1">
            {[
              { id: '', label: 'All' },
              { id: 'ACTIVE', label: 'Active' },
              { id: 'SUSPENDED', label: 'Suspended' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setStatus(f.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  status === f.id ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-200 text-left text-xs font-semibold uppercase tracking-wide text-ink-400">
                <th className="py-2 pr-4">Workspace</th>
                <th className="py-2 pr-4">Plan</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Members</th>
                <th className="py-2 pr-4">Invoices</th>
                <th className="py-2 pr-4">Trial ends</th>
                <th className="py-2"> </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((o) => (
                <tr key={o.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/50">
                  <td className="py-3 pr-4">
                    <p className="font-medium text-ink-800">{o.name}</p>
                    <p className="text-xs text-ink-400">{o.email || o.id}</p>
                  </td>
                  <td className="py-3 pr-4">
                    <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-600">{o.plan}</span>
                  </td>
                  <td className="py-3 pr-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        o.status === 'SUSPENDED' ? 'bg-destructive/10 text-destructive' : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {o.status}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-ink-600">{o.members}</td>
                  <td className="py-3 pr-4 text-ink-600">{o.invoices}</td>
                  <td className="py-3 pr-4 text-ink-500">{shortDate(o.trial_ends_at)}</td>
                  <td className="py-3 text-right">
                    <Link
                      href={`/admin/organizations/${o.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                    >
                      Manage <ArrowRight size={14} />
                    </Link>
                  </td>
                </tr>
              ))}
              {!filtered.length && !error && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-ink-400">
                    No organizations match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
