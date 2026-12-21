import { cookies } from 'next/headers';
import { assertSameOrigin, err, json, readJson } from '@/lib/api';
import {
  BFO_SUPABASE_ACCESS_COOKIE,
  signOutSupabaseToken,
  verifySupabaseAccessToken,
} from '@/lib/supabase-auth';
import { getSupabaseAuthConfig } from '@/lib/supabase-auth-constants';
import { BFO_PASSWORD_RECOVERY_COOKIE, isValidRecoveryPassword } from '@/lib/password-recovery';
import { ipRequestOverLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;

  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') {
    return err('Password recovery is unavailable.', 503);
  }
  const retryAfter = ipRequestOverLimit(req, 'password-reset-complete', 8, 15 * 60_000);
  if (retryAfter > 0) {
    return err('Too many password update attempts. Please try again later.', 429, { retryAfterSec: retryAfter });
  }

  const body = await readJson(req);
  const password = body.password;
  if (!isValidRecoveryPassword(password)) {
    return err(`Your password must be between 12 and 72 characters.`, 422);
  }

  const jar = await cookies();
  const recoveryUserId = jar.get(BFO_PASSWORD_RECOVERY_COOKIE)?.value ?? null;
  const accessToken = jar.get(BFO_SUPABASE_ACCESS_COOKIE)?.value ?? null;
  if (!recoveryUserId || !accessToken) {
    return err('Your password reset session has expired. Request a new reset link.', 401);
  }

  const identity = await verifySupabaseAccessToken(accessToken);
  if (!identity || identity.id !== recoveryUserId) {
    jar.delete(BFO_PASSWORD_RECOVERY_COOKIE);
    return err('Your password reset session has expired. Request a new reset link.', 401);
  }

  const config = getSupabaseAuthConfig();
  if (!config) return err('Password recovery is temporarily unavailable.', 503);

  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ password }),
      cache: 'no-store',
    });

    if (!response.ok) {
      const detail = await response.json().catch(() => ({})) as { msg?: string; message?: string };
      const reason = String(detail.msg || detail.message || '').toLowerCase();
      if (reason.includes('same password')) {
        return err('Choose a password you have not used before.', 422);
      }
      return err('We could not update your password. Please request a fresh reset link and try again.', 400);
    }

    // Revoke other active sessions after a credential reset where Supabase
    // permits global sign-out, then always clear this browser's local cookies.
    try {
      await fetch(`${config.url}/auth/v1/logout?scope=global`, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
    } catch {
      // The password is already updated; local sign-out below still completes.
    }
    await signOutSupabaseToken(accessToken);
    jar.delete(BFO_PASSWORD_RECOVERY_COOKIE);
    return json({ ok: true, message: 'Your password has been updated. Sign in with your new password.' });
  } catch {
    return err('Password recovery is temporarily unavailable. Please try again later.', 503);
  }
}
