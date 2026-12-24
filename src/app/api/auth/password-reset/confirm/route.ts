import { cookies } from 'next/headers';
import { assertSameOrigin, err, json, readJson } from '@/lib/api';
import { getSupabaseAuthConfig } from '@/lib/supabase-auth-constants';
import { verifySupabaseAccessToken, setSupabaseSessionCookies } from '@/lib/supabase-auth';
import { BFO_PASSWORD_RECOVERY_COOKIE, PASSWORD_RECOVERY_TTL_SECONDS, isValidRecoveryTokenHash } from '@/lib/password-recovery';
import { ipRequestOverLimit } from '@/lib/rate-limit';

/**
 * Exchange a recovery token only after an explicit user-initiated POST.
 * GET requests (including email security scanners) never reach this handler.
 */
export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;

  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') {
    return err('Password recovery is unavailable.', 503);
  }

  const retryAfter = ipRequestOverLimit(req, 'password-recovery-confirm', 20, 15 * 60_000);
  if (retryAfter > 0) {
    return err('Too many verification attempts. Please wait and try again.', 429, { retryAfterSec: retryAfter });
  }

  const body = await readJson(req);
  const tokenHash = body.token_hash;
  if (body.type !== 'recovery' || !isValidRecoveryTokenHash(tokenHash)) {
    return err('This password reset link is invalid or has expired. Request a new link.', 400);
  }

  const config = getSupabaseAuthConfig();
  if (!config) return err('Password recovery is temporarily unavailable.', 503);

  try {
    const verified = await fetch(`${config.url}/auth/v1/verify`, {
      method: 'POST',
      headers: {
        apikey: config.publishableKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token_hash: tokenHash, type: 'recovery' }),
      cache: 'no-store',
    });

    if (!verified.ok) {
      return err('This password reset link is invalid, expired, or has already been used. Request a new link.', 400);
    }

    const session = await verified.json() as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_in?: unknown;
      token_type?: unknown;
    };
    if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string') {
      return err('We could not establish a secure recovery session. Request a new link.', 400);
    }

    const identity = await verifySupabaseAccessToken(session.access_token);
    if (!identity) {
      return err('This password reset link is invalid or has expired. Request a new link.', 400);
    }

    await setSupabaseSessionCookies({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: Number(session.expires_in) || 3600,
      token_type: typeof session.token_type === 'string' ? session.token_type : 'bearer',
    });

    const jar = await cookies();
    jar.set(BFO_PASSWORD_RECOVERY_COOKIE, identity.id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: PASSWORD_RECOVERY_TTL_SECONDS,
    });

    return json({ ok: true });
  } catch {
    return err('Password recovery is temporarily unavailable. Please try again later.', 503);
  }
}
