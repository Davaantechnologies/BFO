'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, KeyRound, Loader2, ShieldCheck } from 'lucide-react';

type RecoveryState = 'checking' | 'ready' | 'invalid' | 'complete';

export function ResetPasswordForm() {
  const router = useRouter();
  const [state, setState] = useState<RecoveryState>('checking');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function establishRecoverySession() {
      const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const accessToken = fragment.get('access_token');
      const refreshToken = fragment.get('refresh_token');
      const type = fragment.get('type');
      const authError = fragment.get('error_description') || fragment.get('error');

      // Remove one-time credentials from the address bar before making any
      // network request so they are not copied or left in browsing history.
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }

      if (authError) {
        if (!cancelled) {
          setError('This password reset link is invalid or has expired. Request a new one.');
          setState('invalid');
        }
        return;
      }

      if (accessToken || refreshToken || type) {
        if (!accessToken || !refreshToken || type !== 'recovery') {
          if (!cancelled) {
            setError('This password reset link is incomplete or invalid. Request a new one.');
            setState('invalid');
          }
          return;
        }

        try {
          const response = await fetch('/api/auth/password-reset/session', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              access_token: accessToken,
              refresh_token: refreshToken,
              type,
            }),
          });
          const data = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(data.error || 'This reset link is invalid or has expired.');
          if (!cancelled) setState('ready');
          return;
        } catch (reason) {
          if (!cancelled) {
            setError(reason instanceof Error ? reason.message : 'This reset link is invalid or has expired.');
            setState('invalid');
          }
          return;
        }
      }

      // Permit a refresh/reload after the one-time tokens have been exchanged.
      try {
        const response = await fetch('/api/auth/password-reset/session', { cache: 'no-store' });
        const data = await response.json().catch(() => ({})) as { active?: boolean };
        if (!cancelled) {
          setState(data.active ? 'ready' : 'invalid');
          if (!data.active) setError('This password reset link is invalid or has expired. Request a new one.');
        }
      } catch {
        if (!cancelled) {
          setError('We could not verify this reset link. Please try opening it again.');
          setState('invalid');
        }
      }
    }

    void establishRecoverySession();
    return () => { cancelled = true; };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (password.length < 12 || password.length > 72) {
      setError('Use a password between 12 and 72 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch('/api/auth/password-reset/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'We could not update your password.');
      setPassword('');
      setConfirmPassword('');
      setState('complete');
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'We could not update your password.');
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
          <h1 className="mt-6 text-4xl font-bold leading-tight text-white">Protect your account with a new password.</h1>
          <p className="mt-4 text-sm leading-relaxed text-ink-300">
            Recovery links are single-use and short-lived. After changing your password,
            you will need to sign in again.
          </p>
        </div>
        <p className="relative text-xs text-ink-500">© {new Date().getFullYear()} Davaan Technologies</p>
      </div>

      <div className="flex items-center justify-center bg-white px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <KeyRound size={22} />
          </div>

          {state === 'checking' ? (
            <div className="py-8 text-center">
              <Loader2 size={24} className="mx-auto animate-spin text-brand-600" />
              <p className="mt-4 text-sm text-ink-600">Verifying your secure reset link…</p>
            </div>
          ) : null}

          {state === 'ready' ? (
            <>
              <h2 className="text-2xl font-bold text-ink-900">Set a new password</h2>
              <p className="mt-2 text-sm text-ink-500">Choose a strong password you have not used before.</p>
              <form className="mt-7 space-y-4" onSubmit={submit}>
                <div>
                  <label htmlFor="new-password" className="label">New password</label>
                  <input
                    id="new-password"
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    autoFocus
                    required
                    minLength={12}
                    maxLength={72}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 12 characters"
                  />
                </div>
                <div>
                  <label htmlFor="confirm-password" className="label">Confirm new password</label>
                  <input
                    id="confirm-password"
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={72}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Enter the password again"
                  />
                </div>
                {error ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
                  {busy ? 'Updating password…' : 'Update password'}
                </button>
              </form>
            </>
          ) : null}

          {state === 'invalid' ? (
            <>
              <h2 className="text-2xl font-bold text-ink-900">Reset link unavailable</h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-600">
                {error || 'This password reset link is invalid or has expired.'}
              </p>
              <Link href="/forgot-password" className="btn-primary mt-6 w-full">Request a new reset link</Link>
            </>
          ) : null}

          {state === 'complete' ? (
            <>
              <h2 className="text-2xl font-bold text-ink-900">Password updated</h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-600">
                Your password has been changed successfully. Sign in with your new password.
              </p>
              <Link href="/login" className="btn-primary mt-6 w-full">Go to sign in</Link>
            </>
          ) : null}

          {state !== 'invalid' && state !== 'complete' ? (
            <Link href="/login" className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline">
              <ArrowLeft size={15} /> Back to sign in
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
