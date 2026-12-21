import { NextRequest, NextResponse } from 'next/server';
import {
  BFO_SUPABASE_ACCESS_COOKIE,
  BFO_SUPABASE_REFRESH_COOKIE,
  getSupabaseAuthConfig,
} from './lib/supabase-auth-constants';
import { shouldRefreshSupabaseAccessToken } from './lib/supabase-token';

function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    response.headers.set('Strict-Transport-Security', 'max-age=31536000');
  }
  return response;
}

/**
 * Refresh Supabase Auth sessions before the access token expires.
 *
 * Middleware is not an authorization boundary. Server-side request handlers
 * still validate the access token against Supabase Auth and then bind the
 * verified subject transaction-locally for PostgreSQL RLS in lib/db.ts.
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const accessToken = request.cookies.get(BFO_SUPABASE_ACCESS_COOKIE)?.value ?? null;
  const refreshToken = request.cookies.get(BFO_SUPABASE_REFRESH_COOKIE)?.value ?? null;

  const passThrough = applySecurityHeaders(NextResponse.next({ request }));
  if (accessToken || refreshToken) {
    // Never allow a CDN/browser cache to replay one user's refreshed session
    // or authenticated HTML to another user.
    passThrough.headers.set('Cache-Control', 'private, no-store');
    passThrough.headers.set('Pragma', 'no-cache');
  }

  if (process.env.BFO_AUTH_PROVIDER !== 'supabase' ||
      !refreshToken ||
      !shouldRefreshSupabaseAccessToken(accessToken)) {
    return passThrough;
  }

  const authConfig = getSupabaseAuthConfig();
  if (!authConfig) return passThrough;

  try {
    const authResponse = await fetch(
      `${authConfig.url}/auth/v1/token?grant_type=refresh_token`,
      {
        method: 'POST',
        headers: {
          apikey: authConfig.publishableKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: 'no-store',
      },
    );

    if (!authResponse.ok) {
      // Only a definitive invalid-session response clears cookies. Preserve
      // them on network errors, rate limits and Auth 5xx responses.
      if (authResponse.status === 400 || authResponse.status === 401) {
        const expired = applySecurityHeaders(NextResponse.next({ request }));
        const cookieOptions = {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax' as const,
          path: '/',
          maxAge: 0,
        };
        expired.cookies.set(BFO_SUPABASE_ACCESS_COOKIE, '', cookieOptions);
        expired.cookies.set(BFO_SUPABASE_REFRESH_COOKIE, '', cookieOptions);
        expired.headers.set('Cache-Control', 'private, no-store');
        expired.headers.set('Pragma', 'no-cache');
        return expired;
      }
      return passThrough;
    }

    const session = (await authResponse.json()) as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_in?: unknown;
    };
    if (typeof session.access_token !== 'string' ||
        typeof session.refresh_token !== 'string') {
      return passThrough;
    }

    // Forward rotated credentials to Server Components and Route Handlers in
    // this request as well as saving them in the browser response.
    request.cookies.set(BFO_SUPABASE_ACCESS_COOKIE, session.access_token);
    request.cookies.set(BFO_SUPABASE_REFRESH_COOKIE, session.refresh_token);

    const refreshed = applySecurityHeaders(NextResponse.next({ request }));
    const secure = process.env.NODE_ENV === 'production';
    const expiresIn = Number(session.expires_in);
    refreshed.cookies.set(BFO_SUPABASE_ACCESS_COOKIE, session.access_token, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: Number.isFinite(expiresIn) ? Math.max(60, expiresIn) : 3600,
    });
    refreshed.cookies.set(BFO_SUPABASE_REFRESH_COOKIE, session.refresh_token, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 60,
    });
    refreshed.headers.set('Cache-Control', 'private, no-store');
    refreshed.headers.set('Pragma', 'no-cache');
    return refreshed;
  } catch {
    // A temporary Auth outage must not erase credentials. Protected DB access
    // still fails closed because lib/supabase-auth.ts verifies access tokens.
    return passThrough;
  }
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$|api/health).*)',
  ],
};
