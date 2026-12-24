'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Card } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ShieldCheck } from 'lucide-react';
import { AdminCreateWorkspace } from '@/components/admin-create-workspace';

type UserRow = {
  id: string;
  name: string;
  email: string;
  type: string;
  status: string;
  is_superadmin: number;
  platform_role: string | null;
  created_at: string;
  orgs: string | null;
  org_count: number;
};

const shortDate = (d: unknown) => (d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export default function AdminUsersPage() {
  const { toast } = useToast();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => {
    fetch('/api/admin/users')
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : setUsers(d.users)))
      .catch(() => setError('Could not load users'));
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    if (!q) return users;
    const hay = q.toLowerCase();
    return users.filter((u) => `${u.name} ${u.email} ${u.orgs || ''}`.toLowerCase().includes(hay));
  }, [users, q]);

  async function toggleStatus(u: UserRow) {
    const next = u.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      toast('success', next === 'SUSPENDED' ? `${u.name} suspended` : `${u.name} reactivated`);
      load();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform · Users"
        subtitle="Every BFO account, its workspace memberships and access state. Create a client workspace to provision its first owner; add more people from that workspace."
        actions={<AdminCreateWorkspace onCreated={load} />}
      />

      {error ? (
        <Card>
          <p className="text-sm text-destructive">{error}</p>
        </Card>
      ) : null}

      <Card>
        <input
          type="search"
          placeholder="Search by name, email or workspace…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="input w-full sm:max-w-xs"
        />
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-200 text-left text-xs font-semibold uppercase tracking-wide text-ink-400">
                <th className="py-2 pr-4">Account</th>
                <th className="py-2 pr-4">Workspaces</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Joined</th>
                <th className="py-2"> </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/50">
                  <td className="py-3 pr-4">
                    <p className="flex items-center gap-1.5 font-medium text-ink-800">
                      {u.name}
                      {u.is_superadmin === 1 ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-600">
                          <ShieldCheck size={10} /> ADMIN
                        </span>
                      ) : u.platform_role ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-700">
                          {String(u.platform_role)}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-ink-400">{u.email}</p>
                  </td>
                  <td className="py-3 pr-4 text-ink-600">
                    {u.orgs ? (
                      <Link href="/admin/organizations" className="hover:text-brand-600 hover:underline">
                        {u.orgs}
                      </Link>
                    ) : (
                      <span className="text-ink-400">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        u.status === 'SUSPENDED' ? 'bg-destructive/10 text-destructive' : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-ink-500">{shortDate(u.created_at)}</td>
                  <td className="py-3 text-right">
                    <button
                      className={u.status === 'SUSPENDED' ? 'btn-secondary btn-sm' : 'btn-ghost btn-sm'}
                      disabled={busy}
                      onClick={() => toggleStatus(u)}
                    >
                      {u.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                    </button>
                  </td>
                </tr>
              ))}
              {!filtered.length && !error && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-ink-400">
                    No users match.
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
