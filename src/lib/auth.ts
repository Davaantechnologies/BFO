import { cookies } from 'next/headers';
import { db } from './db';
import { newToken } from './crypto';
import { BFO_SUPABASE_ACCESS_COOKIE, getRequestSupabaseIdentity, signOutSupabaseToken } from './supabase-auth';
import type { Role } from './rbac';

const COOKIE = 'bfo_session';
const SESSION_DAYS = 7;

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  type: string;
  title: string | null;
  is_superadmin?: number;
  /** Internal-team platform access tier (ADMIN | SUPPORT | BILLING), null = none. */
  platform_role?: string | null;
}

export interface Membership {
  org_id: string;
  role: Role;
  org_name: string;
}

export interface AuthContext {
  user: SessionUser;
  memberships: Membership[];
  primaryOrg: Membership | null;
}

export async function createSession(userId: string): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  (await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expires,
  ));
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    expires: new Date(expires),
    secure: process.env.NODE_ENV === 'production',
  });
  return token;
}

export async function destroySession(): Promise<void> {
  if (process.env.BFO_AUTH_PROVIDER === 'supabase') {
    let token: string | null = null;
    try {
      const jar = await cookies();
      token = jar.get(BFO_SUPABASE_ACCESS_COOKIE)?.value ?? null;
    } catch {
      // Route Handlers provide the cookie store.
    }
    await signOutSupabaseToken(token);
    try {
      const jar = await cookies();
      jar.delete(COOKIE);
      jar.delete('bfo_org');
    } catch {
      // Cookie store unavailable.
    }
    return;
  }
  try {
    const jar = await cookies();
    const token = jar.get(COOKIE)?.value;
    if (token) (await db.prepare('DELETE FROM sessions WHERE token = ?').run(token));
    jar.delete(COOKIE);
  } catch {
    /* no cookie store available */
  }
}

export async function getSessionToken(): Promise<string | null> {
  try {
    const jar = await cookies();
    return jar.get(COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

/** Resolve the current auth context (user + memberships), or null. */
export async function getAuth(): Promise<AuthContext | null> {
  let verifiedAuthEmail: string | null = null;
  let row:
    | {
        id: string;
        name: string;
        email: string;
        type: string;
        title: string | null;
        is_superadmin: number;
        platform_role: string | null;
        status: string;
        expires_at?: string | null;
      }
    | undefined;

  if (process.env.BFO_AUTH_PROVIDER === 'supabase') {
    const identity = await getRequestSupabaseIdentity();
    if (!identity) return null;
    verifiedAuthEmail = identity.email.toLowerCase();
    row = (await db
      .prepare(
        `SELECT u.id, u.name, u.email, u.type, u.title, u.is_superadmin, u.platform_role, u.status
         FROM users u WHERE u.auth_user_id = ? LIMIT 1`,
      )
      .get(identity.id)) as typeof row;
  } else {
    const token = await getSessionToken();
    if (!token) return null;
    row = (await db
      .prepare(
        `SELECT u.id, u.name, u.email, u.type, u.title, u.is_superadmin, u.platform_role, u.status, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`,
      )
      .get(token)) as typeof row;
  }

  if (!row) return null;
  if (verifiedAuthEmail && row.email.toLowerCase() !== verifiedAuthEmail) return null;
  if (row.status === 'SUSPENDED') return null;
  if (row.expires_at && row.expires_at < new Date().toISOString()) {
    const token = await getSessionToken();
    if (token) (await db.prepare('DELETE FROM sessions WHERE token = ?').run(token));
    return null;
  }
  const memberships = (await db
    .prepare(
      `SELECT m.org_id, m.role, o.name AS org_name
       FROM memberships m JOIN organizations o ON o.id = m.org_id
       WHERE m.user_id = ? AND m.status = 'ACTIVE'
       ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'MANAGER' THEN 1 WHEN 'STAFF' THEN 2 ELSE 3 END`,
    )
    .all(row.id)) as unknown as Membership[];
  const plainMemberships = memberships.map((m) => ({ ...m }));
  return {
    user: { id: row.id, name: row.name, email: row.email, type: row.type, title: row.title, is_superadmin: row.is_superadmin, platform_role: row.platform_role },
    memberships: plainMemberships,
    primaryOrg: plainMemberships[0] ?? null,
  };
}

/**
 * Which org does this request operate on?
 * Priority: ?orgId= query → bfo_org cookie (client switcher) → primary membership.
 */
export async function resolveOrgId(auth: AuthContext, url: URL): Promise<string | null> {
  const requested = url.searchParams.get('orgId') || url.searchParams.get('org');
  if (requested) {
    return auth.memberships.some((x) => x.org_id === requested) ? requested : null;
  }
  try {
    const jar = await cookies();
    const c = jar.get('bfo_org')?.value;
    if (c && auth.memberships.some((m) => m.org_id === c)) return c;
  } catch {
    /* no cookie store */
  }
  return auth.primaryOrg?.org_id ?? null;
}

/** Set the active workspace cookie (must be a membership of the user). */
export async function setActiveOrg(auth: AuthContext, orgId: string): Promise<boolean> {
  if (!auth.memberships.some((m) => m.org_id === orgId)) return false;
  const jar = await cookies();
  jar.set('bfo_org', orgId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === 'production',
  });
  return true;
}

export function roleFor(auth: AuthContext, orgId: string): Role | null {
  return auth.memberships.find((m) => m.org_id === orgId)?.role ?? null;
}

/**
 * Platform (superadmin) check — the single source of truth used by the
 * Platform navigation, the admin guards and the trial/plan write exemption.
 * DB flag first, then the BFO_SUPERADMIN_EMAILS env fallback.
 */
export function isSuperadmin(auth: { user: { email: string; is_superadmin?: number } }): boolean {
  if (auth.user.is_superadmin === 1) return true;
  // Supabase Auth mode treats the database mapping as the only authority.
  // The legacy environment email allowlist is disabled during the migration.
  if (process.env.BFO_AUTH_PROVIDER === 'supabase') return false;
  const envList = (process.env.BFO_SUPERADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return envList.includes(auth.user.email.toLowerCase());
}
