'use client';

import { useState } from 'react';
import { Plus, Building2 } from 'lucide-react';
import { Field, Modal } from '@/components/ui';
import { useToast } from '@/components/toast';

export function AdminCreateWorkspace({ onCreated }: { onCreated?: () => void }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [plan, setPlan] = useState('GO');
  const [trialDays, setTrialDays] = useState('30');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/admin/orgs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), ownerEmail: ownerEmail.trim(), plan, trialDays: Number(trialDays) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not create workspace');
      toast('success', `${name.trim()} workspace created`);
      setName('');
      setOwnerEmail('');
      setPlan('GO');
      setTrialDays('30');
      setOpen(false);
      onCreated?.();
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn-primary btn-sm" onClick={() => setOpen(true)}>
        <Plus size={15} /> Create workspace
      </button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title="Create a client workspace">
        <form onSubmit={submit} className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/60 p-3">
            <Building2 size={18} className="mt-0.5 shrink-0 text-brand-700" />
            <p className="text-xs leading-relaxed text-ink-600">
              Create a tenant for an existing BFO account. The selected account becomes the workspace owner. New people must register through the normal sign-up flow first.
            </p>
          </div>
          <Field label="Workspace name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Shree Traders" required maxLength={120} />
          </Field>
          <Field label="Existing owner account email" hint="The account must already exist and be active in BFO.">
            <input className="input" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="owner@business.com" required />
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
            <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary btn-sm" disabled={busy || !name.trim() || !ownerEmail.trim()}>
              {busy ? 'Creating…' : 'Create workspace'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
