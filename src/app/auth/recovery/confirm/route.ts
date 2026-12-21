import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSupabaseAuthConfig } from '@/lib/supabase-auth-constants';
import { verifySupabaseAccessToken, setSupabaseSessionCookies } from '@/lib/supabase-auth';
import { BFO_PASSWORD_RECOVERY_COOKIE, PASSWORD_RECOVERY_TTL_SECONDS, passwordRecoveryRedirectUrl } from '@/lib/password-recovery';
import { ipRequestOverLimit } from '@/lib/rate-limit';

function resetRedirect(requestUrl: string, reason?: string): NextResponse {
  const destination = new URL(passwordRecoveryRedirectUrl(requestUrl));
  if (reason) destination.searchParams.set('recovery', reason);
  const response = NextResponse.redirect(destination, { status: 303 });
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  response.headers.set('Pragma', 'no-cache');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  return response;
}

/**
 * Supabase recovery email templates should link here with TokenHash. The
 * one-time hash is exchanged server-to-server, so raw Auth access/refresh
 * tokens never need to appear in the browser URL or JavaScript runtime.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const tokenHash = url.searchParams.get('token_hash') ?? '';
  const type = url.searchParams.get('type') ?? '';

  if (process.env.BFO_AUTH_PROVIDER !== 'supabase' || type !== 'recovery' ||
      tokenHash.length < 20 || tokenHash.length > 512) {
    return resetRedirect(req.url, 'invalid');
  }

  const retryAfter = ipRequestOverLimit(req, 'password-recovery-confirm', 20, 15 * 60_000);
  if (retryAfter > 0) return resetRedirect(req.url, 'rate-limited');

  const config = getSupabaseAuthConfig();
  if (!config) return resetRedirect(req.url, 'unavailable');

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

    if (!verified.ok) return resetRedirect(req.url, 'invalid');

    const session = await verified.json() as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_in?: unknown;
      token_type?: unknown;
    };
    if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string') {
      return resetRedirect(req.url, 'invalid');
    }

    const identity = await verifySupabaseAccessToken(session.access_token);
    if (!identity) return resetRedirect(req.url, 'invalid');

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

    return resetRedirect(req.url);
  } catch {
    return resetRedirect(req.url, 'unavailable');
  }
}
