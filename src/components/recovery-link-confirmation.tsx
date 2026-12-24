'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, Loader2, ShieldCheck } from 'lucide-react';

type ConfirmationState = 'idle' | 'working' | 'invalid';

export function RecoveryLinkConfirmation() {
  const router = useRouter();
  const [state, setState] = useState<ConfirmationState>('idle');
  const [error, setError] = useState('');

  async function continueToReset() {
    if (state === 'working') return;
    setError('');

    // The fragment is not sent in HTTP requests. Read it only after the user
    // presses the button, then remove it before making the verification call.
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const tokenHash = fragment.get('token_hash');
    const type = fragment.get('type');

    window.history.replaceState(null, '', window.location.pathname + window.location.search);

    if (type !== 'recovery' || !tokenHash) {
      setError('This password reset link is incomplete or unavailable. Request a new link.');
      setState('invalid');
      return;
    }

    setState('working');
    try {
      const response = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token_hash: tokenHash, type }),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'This reset link is invalid or has expired.');
      router.replace('/reset-password');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'We could not verify this reset link.');
      setState('invalid');
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-5 py-12">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
          <KeyRound size={22} />
        </div>
        <div className="flex items-center gap-2 text-sm font-semibold text-brand-700">
          <ShieldCheck size={17} /> Secure account recovery
        </div>
        <h1 className="mt-3 text-2xl font-bold text-ink-900">Continue to reset your password</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-600">
          Your reset link is ready. For your security, it will only be verified when you press the button below.
        </p>
        {error ? (
          <p role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          onClick={continueToReset}
          disabled={state === 'working'}
          className="btn-primary mt-7 w-full"
        >
          {state === 'working' ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
          {state === 'working' ? 'Verifying secure link…' : 'Continue to reset password'}
        </button>
        <p className="mt-5 text-center text-xs leading-relaxed text-slate-500">
          If you did not request this reset, you can safely close this page.
        </p>
        <div className="mt-6 text-center">
          <Link href="/login" className="text-sm font-semibold text-brand-700 hover:underline">Back to sign in</Link>
        </div>
      </section>
    </main>
  );
}
