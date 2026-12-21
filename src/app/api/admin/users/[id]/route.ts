import { db } from '@/lib/db';
import { json, err, readJson } from '@/lib/api';
import { guardAdmin, canPlatform } from '@/lib/admin';
import { writeAudit } from '@/lib/audit';

/** GET /api/admin/users/:id — one account with all memberships. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  const { id } = await ctx.params;
  const user = (await db
    .prepare('SELECT id, name, email, type, title, status, is_superadmin, created_at FROM users WHERE id = ?')
    .get(id)) as Record<string, unknown> | undefined;
  if (!user) return err('User not found', 404);
  const memberships = (await db
    .prepare(
      `SELECT m.role, m.status, o.id AS org_id, o.name AS org_name, o.status AS org_status, o.plan
       FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = ?`,
    )
    .all(id)) as Array<Record<string, unknown>>;
  return json({ user, memberships });
}

/** PATCH /api/admin/users/:id — { status: 'ACTIVE'|'SUSPENDED' } (suspend blocks login + sessions). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  if (!canPlatform(g.auth, 'write')) return err('Administrator role required to suspend accounts', 403);
  const { id } = await ctx.params;
  const auth = g.auth;
  if (id === auth.user.id) return err('You cannot suspend your own account', 422);
  const user = (await db.prepare('SELECT id, name, email, status FROM users WHERE id = ?').get(id)) as
    | { id: string; name: string; email: string; status: string }
    | undefined;
  if (!user) return err('User not found', 404);
  const body = await readJson(req);
  const status = String(body.status || '').toUpperCase();
  if (!['ACTIVE', 'SUSPENDED'].includes(status)) return err('status must be ACTIVE or SUSPENDED', 422);

  (await db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, id));
  if (status === 'SUSPENDED' && process.env.BFO_AUTH_PROVIDER !== 'supabase') {
    // Supabase Auth sessions are invalidated by RLS identity mapping through
    // users.status='SUSPENDED'; the legacy sessions table is deny-all in Auth mode.
    (await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id));
  }
  // Audit against the user's primary org (audit_logs.org_id is required).
  const membership = (await db.prepare('SELECT org_id FROM memberships WHERE user_id = ? LIMIT 1').get(id)) as
    | { org_id: string }
    | undefined;
  if (membership) {
    (await writeAudit({
      orgId: membership.org_id,
      userId: auth.user.id,
      userName: auth.user.name,
      action: status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
      entity: 'user',
      entityId: id,
    }));
  }
  return json({ ok: true, status });
}
