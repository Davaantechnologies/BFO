import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import {
  BFO_SUPABASE_ACCESS_COOKIE,
  BFO_SUPABASE_REFRESH_COOKIE,
  getSupabaseAuthConfig,
} from './supabase-auth-constants';

export { BFO_SUPABASE_ACCESS_COOKIE, BFO_SUPABASE_REFRESH_COOKIE };

export interface SupabaseAuthUser {
  id: string;
  email: string;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown>;
}

export interface SupabaseTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  user?: SupabaseAuthUser;
}

type CachedIdentity = { user: SupabaseAuthUser; until: number };
const verifiedUsers = new Map<string, CachedIdentity>();
const CACHE_MS = 10_000;
const MAX_CACHE = 2_000;

// Keep only a one-way digest as the in-memory cache key. Raw bearer tokens
// should not be retained as Map keys or exposed by accidental diagnostics.
function tokenCacheKey(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export async function verifySupabaseAccessToken(token: string): Promise<SupabaseAuthUser | null> {
  if (!token) return null;
  const cacheKey = tokenCacheKey(token);
  const cached = verifiedUsers.get(cacheKey);
  if (cached && cached.until > Date.now()) return cached.user;
  const config = getSupabaseAuthConfig();
  if (!config) return null;
  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!response.ok) {
      verifiedUsers.delete(cacheKey);
      return null;
    }
    const user = (await response.json()) as SupabaseAuthUser;
    if (!user?.id || !user.email || !user.email_confirmed_at) return null;
    if (verifiedUsers.size >= MAX_CACHE) verifiedUsers.clear();
    verifiedUsers.set(cacheKey, { user, until: Date.now() + CACHE_MS });
    return user;
  } catch {
    return null;
  }
}

export async function getRequestSupabaseIdentity(): Promise<SupabaseAuthUser | null> {
  try {
    const jar = await cookies();
    const token = jar.get(BFO_SUPABASE_ACCESS_COOKIE)?.value;
    return token ? verifySupabaseAccessToken(token) : null;
  } catch {
    return null;
  }
}

export async function getRequestJwtClaims(): Promise<Record<string, string> | null> {
  const user = await getRequestSupabaseIdentity();
  if (!user) return null;
  return { sub: user.id, role: 'authenticated', aud: 'authenticated' };
}

export async function setSupabaseSessionCookies(session: SupabaseTokenResponse): Promise<void> {
  if (!session.access_token || !session.refresh_token) {
    throw new Error('Supabase Auth did not return a complete session');
  }

  const jar = await cookies();
  const secure = process.env.NODE_ENV === 'production';
  const expiresIn = Number(session.expires_in);
  const accessMaxAge = Number.isFinite(expiresIn) && expiresIn > 0
    ? Math.max(60, Math.min(Math.floor(expiresIn), 24 * 60 * 60))
    : 3600;

  // Remove the legacy application session cookie as soon as a Supabase Auth
  // session is established. The old DB rows remain untouched for rollback/audit.
  jar.delete('bfo_session');

  jar.set(BFO_SUPABASE_ACCESS_COOKIE, session.access_token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: accessMaxAge,
  });
  jar.set(BFO_SUPABASE_REFRESH_COOKIE, session.refresh_token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 60,
  });
  verifiedUsers.delete(tokenCacheKey(session.access_token));
}

export async function clearSupabaseSessionCookies(): Promise<void> {
  try {
    const jar = await cookies();
    jar.delete(BFO_SUPABASE_ACCESS_COOKIE);
    jar.delete(BFO_SUPABASE_REFRESH_COOKIE);
  } catch {
    // Cookie mutation is available in Route Handlers and Server Actions.
  }
}

export async function signInWithSupabasePassword(email: string, password: string): Promise<SupabaseTokenResponse | null> {
  const config = getSupabaseAuthConfig();
  if (!config) return null;
  try {
    const response = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const session = (await response.json()) as SupabaseTokenResponse;
    return session.access_token && session.refresh_token ? session : null;
  } catch {
    return null;
  }
}

export async function signOutSupabaseToken(token: string | null): Promise<void> {
  const config = getSupabaseAuthConfig();
  if (config && token) {
    try {
      await fetch(`${config.url}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
    } catch {
      // Local cookies are still cleared below; expired/revoked tokens cannot be reused.
    }
    verifiedUsers.delete(tokenCacheKey(token));
  }
  await clearSupabaseSessionCookies();
}
