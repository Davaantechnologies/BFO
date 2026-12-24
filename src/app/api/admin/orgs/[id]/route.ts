import { db, tx } from '@/lib/db';
import { json, err, readJson } from '@/lib/api';
import { guardAdmin, canPlatform } from '@/lib/admin';
import { strictPlan } from '@/lib/plans';
import { newId, newToken, hashPassword } from '@/lib/crypto';
import { checkStaffSeat } from '@/lib/plans';
import { writeAudit } from '@/lib/audit';
import { createSupabaseAuthUser, deleteSupabaseAuthUser } from '@/lib/supabase-admin';

const MEMBER_ROLES = ['OWNER', 'MANAGER', 'STAFF', 'ACCOUNTANT'];

/** GET /api/admin/orgs/:id — cross-tenant workspace detail + members and activity. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  const { id } = await ctx.params;
  const org = (await db.prepare(`SELECT * FROM organizations WHERE id = ?`).get(id)) as Record<string, unknown> | undefined;
  if (!org) return err('Workspace not found', 404);
  const members = (await db.prepare(
    `SELECT m.role, m.status, m.created_at AS joined_at,
            u.id, u.name, u.email, u.type, u.title, u.status AS account_status, u.is_superadmin
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.org_id = ? ORDER BY CASE WHEN m.status = 'ACTIVE' THEN 0 ELSE 1 END, m.created_at`,
  ).all(id)) as Array<Record<string, unknown>>;
  const invoices = (await db.prepare(
    `SELECT id, number AS invoice_number, customer_name, total AS grand_total, status, issue_date AS invoice_date
     FROM invoices WHERE org_id = ? ORDER BY issue_date DESC LIMIT 10`,
  ).all(id)) as Array<Record<string, unknown>>;
  const activity = (await db.prepare(
    `SELECT action, entity, user_name, created_at FROM audit_logs WHERE org_id = ? ORDER BY created_at DESC LIMIT 15`,
  ).all(id)) as Array<Record<string, unknown>>;
  const totals = await db.prepare(
    `SELECT COUNT(*) AS invoices,
            COALESCE(SUM(CASE WHEN status IN ('SENT','PARTIAL','PAID') THEN total ELSE 0 END), 0) AS billed,
            COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN amount_paid ELSE 0 END), 0) AS collected
     FROM invoices WHERE org_id = ?`,
  ).get(id) as { invoices: number; billed: number; collected: number };
  return json({ org, members, invoices, activity, totals });
}

/** POST /api/admin/orgs/:id — add an existing active BFO account to the tenant. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  if (!canPlatform(g.auth, 'write')) return err('Administrator role required to add tenant members', 403);
  const { id } = await ctx.params;
  const org = await db.prepare(`SELECT id, name FROM organizations WHERE id = ?`).get(id);
  if (!org) return err('Workspace not found', 404);

  const body = await readJson(req);
  const email = String(body.email || '').trim().toLowerCase();
  let name = String(body.name || '').trim().slice(0, 80);
  const role = String(body.role || 'STAFF').toUpperCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter a valid account email address', 422);
  if (!MEMBER_ROLES.includes(role)) return err('Role must be OWNER, MANAGER, STAFF or ACCOUNTANT', 422);
  if (!name) name = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const existingUser = await db.prepare(`SELECT id, name, email, status, auth_user_id FROM users WHERE lower(email) = ?`).get(email) as
    | { id: string; name: string; email: string; status: string; auth_user_id?: string | null }
    | undefined;
  if (existingUser?.status === 'SUSPENDED') return err('This account is suspended. Reactivate it before adding it to a tenant.', 422);

  const seatError = await checkStaffSeat(id);
  if (seatError) return err(seatError, 402, { code: 'PLAN_LIMIT' });

  const useSupabaseAuth = process.env.BFO_AUTH_PROVIDER === 'supabase';
  const userId = existingUser?.id ?? newId('usr');
  const memberName = existingUser?.name ?? name;
  let temporaryPassword: string | null = null;
  let authUserId = existingUser?.auth_user_id ?? null;
  let createdAuthUserId: string | null = null;

  if (!existingUser || (useSupabaseAuth && !authUserId)) {
    temporaryPassword = `bfo-${newToken().slice(0, 16)}`;
    if (useSupabaseAuth) {
      try {
        const authUser = await createSupabaseAuthUser({ email, password: temporaryPassword, name: memberName });
        authUserId = authUser.id;
        createdAuthUserId = authUser.id;
      } catch (e) {
        return err((e as Error).message || 'Could not create the member Auth account', 503);
      }
    }
  }

  try {
    await tx(async () => {
      if (!existingUser) {
        await db.prepare(
          `INSERT INTO users (id, name, email, password_hash, type, auth_user_id) VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(userId, memberName, email, hashPassword(temporaryPassword!), role === 'ACCOUNTANT' ? 'PROFESSIONAL' : 'BUSINESS', authUserId);
      } else if (useSupabaseAuth && !existingUser.auth_user_id && authUserId) {
        await db.prepare('UPDATE users SET auth_user_id = ? WHERE id = ? AND auth_user_id IS NULL')
          .run(authUserId, userId);
      }
      const existingMembership = await db.prepare(
        `SELECT id, status FROM memberships WHERE org_id = ? AND user_id = ?`,
      ).get(id, userId) as { id: string; status: string } | undefined;
      if (existingMembership?.status === 'ACTIVE') throw new Error('This user is already an active member of the workspace');
      if (existingMembership) {
        await db.prepare(`UPDATE memberships SET role = ?, status = 'ACTIVE' WHERE id = ?`).run(role, existingMembership.id);
      } else {
        await db.prepare(`INSERT INTO memberships (id, user_id, org_id, role, status) VALUES (?, ?, ?, ?, 'ACTIVE')`)
          .run(newId('mem'), userId, id, role);
      }
    });
  } catch (e) {
    if (createdAuthUserId) {
      try { await deleteSupabaseAuthUser(createdAuthUserId); }
      catch (cleanupError) { console.error('[bfo] Auth rollback failed after member creation error:', cleanupError); }
    }
    return err((e as Error).message || 'Could not add member', 422);
  }

  await writeAudit({
    orgId: id, userId: g.auth.user.id, userName: g.auth.user.name,
    action: existingUser && !temporaryPassword ? 'TENANT_MEMBER_ADDED' : 'TENANT_ACCOUNT_CREATED',
    entity: 'user', entityId: userId,
    details: { member: email, role, accountCreated: Boolean(temporaryPassword) },
  });
  return json({
    ok: true,
    user: { id: userId, name: memberName, email },
    role,
    accountCreated: Boolean(temporaryPassword),
    temporaryPassword,
  }, 201);
}

/** PATCH /api/admin/orgs/:id — workspace lifecycle, plan, trial and member access. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  const { id } = await ctx.params;
  const org = (await db.prepare('SELECT id, name, status, plan FROM organizations WHERE id = ?').get(id)) as
    | { id: string; name: string; status: string; plan: string }
    | undefined;
  if (!org) return err('Workspace not found', 404);
  const body = await readJson(req);
  const auth = g.auth;

  if (body.memberAction === 'role' || body.memberAction === 'remove') {
    if (!canPlatform(g.auth, 'write')) return err('Administrator role required to manage tenant members', 403);
    const userId = String(body.userId || '').trim();
    if (!userId) return err('Missing userId', 422);
    if (userId === auth.user.id && body.memberAction === 'remove') return err('You cannot remove your own account from this tenant here', 422);
    const target = await db.prepare(
      `SELECT m.id, m.role, m.status, u.name, u.email FROM memberships m
       JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.user_id = ?`,
    ).get(id, userId) as { id: string; role: string; status: string; name: string; email: string } | undefined;
    if (!target) return err('Membership not found', 404);
    if (target.status !== 'ACTIVE') return err('This membership is not active', 422);

    const nextRole = String(body.role || '').toUpperCase();
    if (body.memberAction === 'role' && !MEMBER_ROLES.includes(nextRole)) return err('Invalid tenant role', 422);
    try {
      await tx(async () => {
        if (target.role === 'OWNER' && (body.memberAction === 'remove' || nextRole !== 'OWNER')) {
          const owners = await db.prepare(
            `SELECT COUNT(*) AS n FROM memberships m JOIN users u ON u.id = m.user_id
             WHERE m.org_id = ? AND m.status = 'ACTIVE' AND m.role = 'OWNER' AND u.status = 'ACTIVE'`,
          ).get(id) as { n: number };
          if (Number(owners.n) <= 1) throw new Error('A workspace must keep at least one active owner');
        }
        if (body.memberAction === 'remove') {
          await db.prepare(`UPDATE memberships SET status = 'REVOKED' WHERE id = ?`).run(target.id);
        } else {
          await db.prepare(`UPDATE memberships SET role = ? WHERE id = ?`).run(nextRole, target.id);
        }
      });
    } catch (e) {
      return err((e as Error).message || 'Could not update member access', 422);
    }

    await writeAudit({
      orgId: id, userId: auth.user.id, userName: auth.user.name,
      action: body.memberAction === 'remove' ? 'TENANT_MEMBER_REMOVED' : 'TENANT_MEMBER_ROLE_CHANGED',
      entity: 'user', entityId: userId,
      details: { member: target.email, previousRole: target.role, role: body.memberAction === 'role' ? nextRole : null },
    });
    return json({ ok: true, memberAction: body.memberAction, role: body.memberAction === 'role' ? nextRole : null });
  }

  if (typeof body.status === 'string') {
    if (!canPlatform(g.auth, 'write')) return err('Administrator role required to suspend or reactivate', 403);
    const status = body.status.toUpperCase();
    if (!['ACTIVE', 'SUSPENDED'].includes(status)) return err('status must be ACTIVE or SUSPENDED', 422);
    await db.prepare('UPDATE organizations SET status = ? WHERE id = ?').run(status, id);
    await writeAudit({ orgId: id, userId: auth.user.id, userName: auth.user.name, action: status === 'SUSPENDED' ? 'ORG_SUSPENDED' : 'ORG_REACTIVATED', entity: 'organization', entityId: id });
    return json({ ok: true, status });
  }
  if (typeof body.plan !== 'undefined') {
    if (!canPlatform(g.auth, 'billing')) return err('Billing role required to change plans', 403);
    const plan = strictPlan(body.plan);
    if (!plan) return err('Invalid plan (GO | PLUS | PRO)', 422);
    await db.prepare('UPDATE organizations SET plan = ? WHERE id = ?').run(plan, id);
    await writeAudit({ orgId: id, userId: auth.user.id, userName: auth.user.name, action: 'PLAN_SET', entity: 'organization', entityId: id, details: { plan } });
    return json({ ok: true, plan });
  }
  if (typeof body.trialDays === 'number') {
    if (!canPlatform(g.auth, 'billing')) return err('Billing role required to change trials', 403);
    if (body.trialDays < -3650 || body.trialDays > 3650) return err('trialDays out of range', 422);
    const d = new Date();
    d.setDate(d.getDate() + body.trialDays);
    await db.prepare('UPDATE organizations SET trial_ends_at = ? WHERE id = ?').run(d.toISOString(), id);
    await writeAudit({ orgId: id, userId: auth.user.id, userName: auth.user.name, action: 'TRIAL_EXTENDED', entity: 'organization', entityId: id, details: { trialDays: body.trialDays } });
    return json({ ok: true, trial_ends_at: d.toISOString() });
  }
  if (body.clearTrial === true) {
    if (!canPlatform(g.auth, 'billing')) return err('Billing role required to change trials', 403);
    await db.prepare('UPDATE organizations SET trial_ends_at = NULL WHERE id = ?').run(id);
    await writeAudit({ orgId: id, userId: auth.user.id, userName: auth.user.name, action: 'TRIAL_CLEARED', entity: 'organization', entityId: id });
    return json({ ok: true, trial_ends_at: null });
  }
  return err('Nothing to update', 422);
}
