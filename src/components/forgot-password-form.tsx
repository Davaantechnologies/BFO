'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Mail, ShieldCheck } from 'lucide-react';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Unable to send a reset link right now.');
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to send a reset link right now.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-ink-950 p-10">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-violet-600/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-lg font-black text-white">B</div>
          <div>
            <p className="font-bold text-white">Business Finance OS</p>
            <p className="text-xs uppercase tracking-widest text-brand-300">by Davaan Technologies</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-brand-300">
            <ShieldCheck size={24} />
          </div>
          <h1 className="mt-6 text-4xl font-bold leading-tight text-white">A secure way back into your finance workspace.</h1>
          <p className="mt-4 text-sm leading-relaxed text-ink-300">
            We will send a one-time recovery link to the email address on your BFO account.
            The link expires and can only be used to set a new password.
          </p>
        </div>
        <p className="relative text-xs text-ink-500">© {new Date().getFullYear()} Davaan Technologies</p>
      </div>

      <div className="flex items-center justify-center bg-white px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <Mail size={22} />
          </div>
          {sent ? (
            <>
              <h2 className="text-2xl font-bold text-ink-900">Check your email</h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-600">
                If a BFO account exists for <span className="font-semibold text-ink-800">{email}</span>,
                a password reset link will arrive shortly. Check your spam folder too.
              </p>
              <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                For your security, this page does not reveal whether an email address has a BFO account.
              </p>
              <button type="button" onClick={() => setSent(false)} className="btn-secondary mt-6 w-full">
                Try another email address
              </button>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold text-ink-900">Forgot your password?</h2>
              <p className="mt-2 text-sm text-ink-500">Enter the email address associated with your BFO account.</p>
              <form className="mt-7 space-y-4" onSubmit={submit}>
                <div>
                  <label htmlFor="recovery-email" className="label">Account email</label>
                  <input
                    id="recovery-email"
                    className="input"
                    type="email"
                    autoComplete="email"
                    autoFocus
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@company.com"
                  />
                </div>
                {error ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
                  {busy ? 'Sending reset link…' : 'Send reset link'}
                </button>
              </form>
            </>
          )}
          <Link href="/login" className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline">
            <ArrowLeft size={15} /> Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
