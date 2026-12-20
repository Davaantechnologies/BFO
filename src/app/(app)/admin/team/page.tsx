'use client';

import { useEffect, useState } from 'react';
import { PageHeader, Card, Badge, Spinner, ErrorNote, Field } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ShieldCheck, UserPlus, Trash2 } from 'lucide-react';

type TeamMember = {
  id: string;
  name: string;
  email: string;
  status: string;
  is_superadmin: number;
  platform_role: string | null;
  role: 'ADMIN' | 'SUPPORT' | 'BILLING';
  via: 'FOUNDER' | 'GRANTED';
  created_at: string;
};

const ROLE_TONE: Record<string, string> = { ADMIN: 'indigo', SUPPORT: 'blue', BILLING: 'violet' };
const ROLE_BLURB: Record<string, string> = {
  ADMIN: 'Full platform control — workspaces, users, plans, trials and the internal team.',
  BILLING: 'Plans and trials only — cannot suspend workspaces or manage users.',
  SUPPORT: 'Read-only across workspaces — diagnostics and member viewing, no changes.',
};

export default function AdminTeamPage() {
  const { toast } = useToast();
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [myRole, setMyRole] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [grantEmail, setGrantEmail] = useState('');
  const [grantRole, setGrantRole] = useState<'SUPPORT' | 'BILLING' | 'ADMIN'>('SUPPORT');

  const load = () => {
    fetch('/api/admin/platform-team')
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else {
          setTeam(d.team);
          setMyRole(d.myRole || '');
        }
      })
      .catch(() => setError('Could not load the platform team'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const isAdmin = myRole === 'ADMIN';

  async function changeRole(member: TeamMember, role: 'ADMIN' | 'SUPPORT' | 'BILLING' | 'REVOKE') {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/platform-team', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: member.id, role }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      toast('success', role === 'REVOKE' ? `Access revoked for ${member.name}` : `${member.name} → ${role}`);
      load();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function grant(e: React.FormEvent) {
    e.preventDefault();
    if (!grantEmail.trim()) return;
    setBusy(true);
    try {
      // Resolve the account first (grant works on any existing user).
      const list = await fetch('/api/admin/users').then((r) => r.json());
      const target = (list.users || []).find(
        (u: { email: string }) => u.email.toLowerCase() === grantEmail.trim().toLowerCase(),
      );
      if (!target) throw new Error('No account with that email — they must register first');
      const res = await fetch('/api/admin/platform-team', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: target.id, role: grantRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      toast('success', `${target.name} now has ${grantRole} access`);
      setGrantEmail('');
      load();
    } catch (err2) {
      toast('error', (err2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform · Internal team"
        subtitle="Who can operate the BFO platform, and exactly what each access level can do."
      />

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="grid gap-3 sm:grid-cols-3">
        {(['ADMIN', 'BILLING', 'SUPPORT'] as const).map((r) => (
          <Card key={r}>
            <div className="flex items-center gap-2">
              <Badge tone={ROLE_TONE[r]}>{r}</Badge>
              <span className="text-xs text-ink-400">{team.filter((m) => m.role === r).length} member(s)</span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-500">{ROLE_BLURB[r]}</p>
          </Card>
        ))}
      </div>

      {isAdmin ? (
        <Card>
          <h2 className="text-sm font-semibold text-ink-700">Grant platform access</h2>
          <p className="mt-1 text-xs text-ink-400">
            The person needs an existing BFO account (they register normally first). You can change or revoke access
            any time below.
          </p>
          <form onSubmit={grant} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label="Account email">
              <input
                type="email"
                value={grantEmail}
                onChange={(e) => setGrantEmail(e.target.value)}
                placeholder="teammate@company.com"
                className="input w-full"
                required
              />
            </Field>
            <Field label="Access level">
              <select
                value={grantRole}
                onChange={(e) => setGrantRole(e.target.value as typeof grantRole)}
                className="input w-full sm:w-44"
              >
                <option value="SUPPORT">SUPPORT — read-only</option>
                <option value="BILLING">BILLING — plans & trials</option>
                <option value="ADMIN">ADMIN — full control</option>
              </select>
            </Field>
            <button type="submit" disabled={busy} className="btn-primary btn-sm h-10 px-4 disabled:opacity-50">
              <UserPlus size={15} className="mr-1.5" /> Grant access
            </button>
          </form>
        </Card>
      ) : (
        <Card>
          <p className="text-sm text-ink-500">
            You have <span className="font-semibold">{myRole || 'no'}</span> platform access — only founders (ADMIN)
            can change team access.
          </p>
        </Card>
      )}

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink-700">Platform access holders</h2>
          <span className="text-xs text-ink-400">Founder access comes from the superadmin flag / env list</span>
        </div>
        {loading ? (
          <div className="py-8">
            <Spinner label="Loading team…" />
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-200 text-left text-xs font-semibold uppercase tracking-wide text-ink-400">
                  <th className="py-2 pr-4">Person</th>
                  <th className="py-2 pr-4">Access</th>
                  <th className="py-2 pr-4">Source</th>
                  <th className="py-2 pr-4">Account</th>
                  <th className="py-2 text-right">{isAdmin ? 'Actions' : ''}</th>
                </tr>
              </thead>
              <tbody>
                {team.map((m) => (
                  <tr key={m.id} className="border-b border-ink-100 last:border-0">
                    <td className="py-2.5 pr-4">
                      <p className="flex items-center gap-1.5 font-medium text-ink-800">
                        {m.name}
                        {m.via === 'FOUNDER' ? <ShieldCheck size={13} className="text-brand-600" /> : null}
                      </p>
                      <p className="text-xs text-ink-400">{m.email}</p>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={ROLE_TONE[m.role] || 'gray'}>{m.role}</Badge>
                    </td>
                    <td className="py-2.5 pr-4 text-xs font-semibold uppercase tracking-wide text-ink-400">{m.via}</td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={m.status === 'ACTIVE' ? 'green' : 'red'}>{m.status}</Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      {isAdmin && m.via === 'GRANTED' ? (
                        <div className="flex justify-end gap-2">
                          <select
                            value={m.role}
                            disabled={busy}
                            onChange={(e) => changeRole(m, e.target.value as TeamMember['role'])}
                            className="input py-1 pl-2 pr-7 text-xs"
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="SUPPORT">SUPPORT</option>
                            <option value="BILLING">BILLING</option>
                          </select>
                          <button
                            disabled={busy}
                            onClick={() => changeRole(m, 'REVOKE')}
                            className="btn-ghost rounded-md p-1.5 text-ink-400 hover:text-destructive disabled:opacity-50"
                            title="Revoke platform access"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-ink-300">{m.via === 'FOUNDER' ? 'locked' : '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
                {!team.length && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-ink-400">
                      No platform access holders yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
