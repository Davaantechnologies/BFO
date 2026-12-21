import { cookies } from 'next/headers';
import { assertSameOrigin, err, json, readJson } from '@/lib/api';
import {
  BFO_SUPABASE_ACCESS_COOKIE,
  BFO_SUPABASE_REFRESH_COOKIE,
  setSupabaseSessionCookies,
  verifySupabaseAccessToken,
} from '@/lib/supabase-auth';
import { getSupabaseAuthConfig } from '@/lib/supabase-auth-constants';
import { BFO_PASSWORD_RECOVERY_COOKIE, PASSWORD_RECOVERY_TTL_SECONDS } from '@/lib/password-recovery';
import { ipRequestOverLimit } from '@/lib/rate-limit';

export async function GET() {
  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') return json({ active: false });
  const jar = await cookies();
  const recoveryUserId = jar.get(BFO_PASSWORD_RECOVERY_COOKIE)?.value ?? null;
  const accessToken = jar.get(BFO_SUPABASE_ACCESS_COOKIE)?.value ?? null;
  if (!recoveryUserId || !accessToken) return json({ active: false });

  const identity = await verifySupabaseAccessToken(accessToken);
  return json({ active: Boolean(identity && identity.id === recoveryUserId) });
}

export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;

  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') {
    return err('Password recovery is unavailable.', 503);
  }
  const retryAfter = ipRequestOverLimit(req, 'password-reset-session', 20, 60_000);
  if (retryAfter > 0) {
    return err('Too many requests. Please try again shortly.', 429, { retryAfterSec: retryAfter });
  }

  const body = await readJson(req);
  const accessToken = typeof body.access_token === 'string' ? body.access_token : '';
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token : '';
  if (body.type !== 'recovery' || accessToken.length < 20 || accessToken.length > 8192 ||
      refreshToken.length < 20 || refreshToken.length > 8192) {
    return err('This password reset link is invalid or has expired. Request a new link.', 400);
  }

  const identity = await verifySupabaseAccessToken(accessToken);
  if (!identity) {
    return err('This password reset link is invalid or has expired. Request a new link.', 400);
  }

  const config = getSupabaseAuthConfig();
  if (!config) return err('Password recovery is temporarily unavailable.', 503);

  // Validate that the refresh token belongs to a live Auth session before
  // installing it in an HttpOnly cookie.
  try {
    const refreshResponse = await fetch(`${config.url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: 'no-store',
    });
    if (!refreshResponse.ok) {
      return err('This password reset link is invalid or has expired. Request a new link.', 400);
    }
    const session = await refreshResponse.json() as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_in?: unknown;
      token_type?: unknown;
    };
    if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string') {
      return err('This password reset link is invalid or has expired. Request a new link.', 400);
    }
    const refreshedIdentity = await verifySupabaseAccessToken(session.access_token);
    if (!refreshedIdentity || refreshedIdentity.id !== identity.id) {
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
