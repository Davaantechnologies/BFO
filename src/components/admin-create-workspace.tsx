'use client';

import { useState } from 'react';
import { Copy, Plus, Building2, CheckCircle2 } from 'lucide-react';
import { Field, Modal } from '@/components/ui';
import { useToast } from '@/components/toast';

type NewOwnerCredential = { workspace: string; email: string; password: string };

export function AdminCreateWorkspace({ onCreated }: { onCreated?: () => void }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [plan, setPlan] = useState('GO');
  const [trialDays, setTrialDays] = useState('30');
  const [busy, setBusy] = useState(false);
  const [credential, setCredential] = useState<NewOwnerCredential | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/admin/orgs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          ownerEmail: ownerEmail.trim(),
          ownerName: ownerName.trim(),
          plan,
          trialDays: Number(trialDays),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not create workspace');

      toast('success', `${name.trim()} workspace created`);
      onCreated?.();
      if (data.accountCreated && data.temporaryPassword) {
        setCredential({ workspace: name.trim(), email: ownerEmail.trim(), password: data.temporaryPassword });
        setName('');
        setOwnerEmail('');
        setOwnerName('');
        setPlan('GO');
        setTrialDays('30');
      } else {
        setName('');
        setOwnerEmail('');
        setOwnerName('');
        setPlan('GO');
        setTrialDays('30');
        setOpen(false);
      }
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyPassword() {
    if (!credential) return;
    try {
      await navigator.clipboard.writeText(credential.password);
      toast('success', 'Temporary password copied');
    } catch {
      toast('error', 'Clipboard access is unavailable in this browser');
    }
  }

  function closeModal() {
    if (busy) return;
    setCredential(null);
    setOpen(false);
  }

  return (
    <>
      <button type="button" className="btn-primary btn-sm" onClick={() => setOpen(true)}>
        <Plus size={15} /> Create workspace
      </button>
      <Modal open={open} onClose={closeModal} title={credential ? 'Owner account created' : 'Create a client workspace'}>
        {credential ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-emerald-900">{credential.workspace} is ready</p>
                <p className="mt-0.5 text-xs leading-relaxed text-emerald-800">A new owner account was created. This temporary password is shown once—share it privately with the owner.</p>
              </div>
            </div>
            <div>
              <p className="label">Owner login</p>
              <p className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm text-ink-800">{credential.email}</p>
            </div>
            <div>
              <p className="label">Temporary password</p>
              <code className="block select-all break-all rounded-lg border border-ink-200 bg-white px-3 py-3 text-sm font-semibold text-ink-900">{credential.password}</code>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-ink-100 pt-3">
              <button type="button" className="btn-secondary btn-sm" onClick={() => void copyPassword()}><Copy size={14} /> Copy password</button>
              <button type="button" className="btn-primary btn-sm" onClick={closeModal}>Done</button>
            </div>
            <p className="text-[11px] leading-relaxed text-ink-500">The password is stored as a hash, not in the workspace audit trail. The owner should use it to sign in and change it through the account-security process once available.</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/60 p-3">
              <Building2 size={18} className="mt-0.5 shrink-0 text-brand-700" />
              <p className="text-xs leading-relaxed text-ink-600">
                Create a tenant and assign its owner. Existing BFO accounts keep their current credentials; a new account receives a one-time temporary password.
              </p>
            </div>
            <Field label="Workspace name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Shree Traders" required maxLength={120} />
            </Field>
            <Field label="Owner email" hint="An existing account is linked. Otherwise BFO creates a new owner account.">
              <input className="input" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="owner@business.com" required />
            </Field>
            <Field label="Owner name (new account only)">
              <input className="input" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Owner full name" maxLength={80} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Initial plan">
                <select className="input" value={plan} onChange={(e) => setPlan(e.target.value)}>
                  <option value="GO">GO</option><option value="PLUS">PLUS</option><option value="PRO">PRO</option>
                </select>
              </Field>
              <Field label="Trial (days)">
                <input className="input" type="number" min="0" max="365" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} required />
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-ink-100 pt-3">
              <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={closeModal}>Cancel</button>
              <button type="submit" className="btn-primary btn-sm" disabled={busy || !name.trim() || !ownerEmail.trim()}>
                {busy ? 'Creating…' : 'Create workspace'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
