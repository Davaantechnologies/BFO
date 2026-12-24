import { db } from '@/lib/db';
import { json, err, readJson } from '@/lib/api';
import { guardAdmin, canPlatform } from '@/lib/admin';
import { hashPassword, newId, newToken } from '@/lib/crypto';
import { createSupabaseAuthUser, deleteSupabaseAuthUser } from '@/lib/supabase-admin';
import { writeAudit } from '@/lib/audit';

const ALLOWED_ROLES = ['ADMIN', 'SUPPORT', 'BILLING'] as const;

/**
 * POST /api/admin/platform-team — create/link a BFO account and grant platform access.
 * The Supabase Auth identity is created from this trusted server route only.
 */
export async function POST(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  if (!canPlatform(g.auth, 'write')) return err('Administrator role required', 403);

  const body = await readJson(req);
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim().slice(0, 80);
  const role = String(body.role || 'SUPPORT').trim().toUpperCase();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter a valid email address', 422);
  if (name.length < 2) return err('Name must contain at least 2 characters', 422);
  if (!ALLOWED_ROLES.includes(role as (typeof ALLOWED_ROLES)[number])) {
    return err('Role must be ADMIN, SUPPORT or BILLING', 422);
  }

  const existing = await db.prepare(
    'SELECT id, name, email, status, auth_user_id, is_superadmin FROM users WHERE lower(email) = ?',
  ).get(email) as
    | { id: string; name: string; email: string; status: string; auth_user_id: string | null; is_superadmin: number }
    | undefined;

  if (existing?.status === 'SUSPENDED') return err('This account is suspended. Reactivate it before granting platform access.', 422);
  if (existing?.is_superadmin === 1) return err('The founder account already has protected ADMIN access.', 422);

  const useSupabaseAuth = process.env.BFO_AUTH_PROVIDER === 'supabase';
  const userId = existing?.id ?? newId('usr');
  const memberName = existing?.name ?? name;
  let authUserId = existing?.auth_user_id ?? null;
  let temporaryPassword: string | null = null;
  let createdAuthUserId: string | null = null;

  if (!existing || (useSupabaseAuth && !authUserId)) {
    temporaryPassword = `bfo-${newToken().slice(0, 16)}`;
    if (useSupabaseAuth) {
      try {
        const authUser = await createSupabaseAuthUser({ email, password: temporaryPassword, name: memberName });
        authUserId = authUser.id;
        createdAuthUserId = authUser.id;
      } catch (e) {
        return err((e as Error).message || 'Could not create the platform team Auth account', 503);
      }
    }
  }

  try {
    if (existing && temporaryPassword) {
      await db.prepare(
        'UPDATE users SET platform_role = ?, auth_user_id = COALESCE(auth_user_id, ?), password_hash = ? WHERE id = ?',
      ).run(role, authUserId, hashPassword(temporaryPassword), userId);
    } else if (existing) {
      await db.prepare(
        'UPDATE users SET platform_role = ?, auth_user_id = COALESCE(auth_user_id, ?) WHERE id = ?',
      ).run(role, authUserId, userId);
    } else {
      await db.prepare(
        `INSERT INTO users (id, name, email, password_hash, type, status, platform_role, auth_user_id)
         VALUES (?, ?, ?, ?, 'PROFESSIONAL', 'ACTIVE', ?, ?)`,
      ).run(userId, memberName, email, hashPassword(temporaryPassword || newToken()), role, authUserId);
    }
  } catch (e) {
    if (createdAuthUserId) {
      try { await deleteSupabaseAuthUser(createdAuthUserId); }
      catch (cleanupError) { console.error('[bfo] Auth rollback failed after platform-user creation error:', cleanupError); }
    }
    return err((e as Error).message || 'Could not create platform team account', 422);
  }

  await writeAudit({
    orgId: 'platform',
    userId: g.auth.user.id,
    userName: g.auth.user.name,
    action: existing ? 'PLATFORM_ACCESS_GRANTED' : 'PLATFORM_TEAM_ACCOUNT_CREATED',
    entity: 'user',
    entityId: userId,
    details: { target: email, role, accountCreated: Boolean(temporaryPassword) },
  });

  return json({
    ok: true,
    user: { id: userId, name: memberName, email },
    role,
    accountCreated: Boolean(temporaryPassword),
    temporaryPassword,
  }, 201);
}
