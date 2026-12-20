import { db } from '@/lib/db';
import { json, err, readJson } from '@/lib/api';
import { guardAdmin, canPlatform, platformRole, type PlatformRole } from '@/lib/admin';
import { writeAudit } from '@/lib/audit';

/**
 * GET /api/admin/platform-team — who has internal-team access and at which
 * tier (founder flag/env always renders as ADMIN).
 */
export async function GET(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;

  const rows = (await db
    .prepare(
      `SELECT id, name, email, status, is_superadmin, platform_role, created_at
       FROM users
       WHERE is_superadmin = 1 OR platform_role IS NOT NULL
       ORDER BY is_superadmin DESC, created_at ASC`,
    )
    .all()) as Array<Record<string, unknown>>;

  const team = rows.map((r) => ({
    ...r,
    role: r.is_superadmin === 1 ? 'ADMIN' : String(r.platform_role || '').toUpperCase(),
    via: r.is_superadmin === 1 ? 'FOUNDER' : 'GRANTED',
  }));
  return json({ team, myRole: platformRole(g.auth) });
}

/**
 * PATCH /api/admin/platform-team — grant / change / revoke internal-team
 * access. ADMIN only.
 * Body: { userId: string, role: 'ADMIN' | 'SUPPORT' | 'BILLING' | 'REVOKE' }
 */
export async function PATCH(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  if (!canPlatform(g.auth, 'write')) return err('Administrator role required', 403);

  const body = await readJson(req);
  const userId = String(body.userId || '').trim();
  const role = String(body.role || '').trim().toUpperCase();
  if (!userId) return err('Missing userId', 422);
  if (!['ADMIN', 'SUPPORT', 'BILLING', 'REVOKE'].includes(role)) {
    return err('role must be ADMIN, SUPPORT, BILLING or REVOKE', 422);
  }

  const target = (await db
    .prepare('SELECT id, name, email, is_superadmin, platform_role FROM users WHERE id = ?')
    .get(userId)) as { id: string; name: string; email: string; is_superadmin: number; platform_role: string | null } | undefined;
  if (!target) return err('User not found', 404);

  // Never let an admin lock themselves out, and never strip the founder flag.
  if (target.id === g.auth.user.id) return err('You cannot change your own platform access', 422);
  if (target.is_superadmin === 1) {
    return err('This account has founder-level access (flag/env) and cannot be changed here', 422);
  }

  const next = role === 'REVOKE' ? null : role;
  (await db.prepare('UPDATE users SET platform_role = ? WHERE id = ?').run(next, userId));

  // Audit against the target's workspace when they have one (audit.org_id is NOT NULL).
  const membership = (await db
    .prepare(`SELECT org_id FROM memberships WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`)
    .get(userId)) as { org_id: string } | undefined;
  await writeAudit({
    orgId: membership?.org_id ?? 'platform',
    userId: g.auth.user.id,
    userName: g.auth.user.name,
    action: next ? `PLATFORM_ACCESS_${next}` : 'PLATFORM_ACCESS_REVOKED',
    entity: 'user',
    entityId: userId,
    details: { target: target.email, role: next },
  });

  return json({ ok: true, userId, role: next });
}
