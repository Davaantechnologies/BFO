import { NextRequest, NextResponse } from 'next/server';
import { BFO_SUPABASE_ACCESS_COOKIE, BFO_SUPABASE_REFRESH_COOKIE, getSupabaseAuthConfig } from './lib/supabase-auth-constants';

function tokenExpiry(token: string): number {
  try {
    const payload = token.split('.')[1];
    if (!payload) return 0;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
    return Number(parsed.exp) || 0;
  } catch {
    return 0;
  }
}

export async function middleware(request: NextRequest) {
  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') return NextResponse.next();

  const accessToken = request.cookies.get(BFO_SUPABASE_ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(BFO_SUPABASE_REFRESH_COOKIE)?.value;
  if (!refreshToken) return NextResponse.next();

  const exp = accessToken ? tokenExpiry(accessToken) : 0;
  if (accessToken && exp > Math.floor(Date.now() / 1000) + 120) {
    return NextResponse.next();
  }

  const config = getSupabaseAuthConfig();
  if (!config) return NextResponse.next();

  try {
    const refreshResponse = await fetch(`${config.url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: 'no-store',
    });
    if (!refreshResponse.ok) {
      const response = NextResponse.next();
      response.cookies.delete(BFO_SUPABASE_ACCESS_COOKIE);
      response.cookies.delete(BFO_SUPABASE_REFRESH_COOKIE);
      return response;
    }

    const session = await refreshResponse.json() as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!session.access_token || !session.refresh_token) {
      const response = NextResponse.next();
      response.cookies.delete(BFO_SUPABASE_ACCESS_COOKIE);
      response.cookies.delete(BFO_SUPABASE_REFRESH_COOKIE);
      return response;
    }

    request.cookies.set(BFO_SUPABASE_ACCESS_COOKIE, session.access_token);
    request.cookies.set(BFO_SUPABASE_REFRESH_COOKIE, session.refresh_token);
    const response = NextResponse.next({ request });
    const secure = process.env.NODE_ENV === 'production';
    response.cookies.set(BFO_SUPABASE_ACCESS_COOKIE, session.access_token, {
      httpOnly: true, secure, sameSite: 'lax', path: '/',
      maxAge: Math.max(60, Number(session.expires_in) || 3600),
    });
    response.cookies.set(BFO_SUPABASE_REFRESH_COOKIE, session.refresh_token, {
      httpOnly: true, secure, sameSite: 'lax', path: '/',
      maxAge: 60 * 60 * 24 * 60,
    });
    return response;
  } catch {
    // Do not turn a transient Auth outage into a forged/unauthenticated session.
    return NextResponse.next();
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/health).*)'],
};
