import { db } from '@/lib/db';
import { json, err, readJson } from '@/lib/api';
import { guardAdmin, canPlatform } from '@/lib/admin';
import { normalizePlan } from '@/lib/plans';
import { writeAudit } from '@/lib/audit';

/** GET /api/admin/orgs/:id — full cross-tenant workspace detail + member accounts. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  const { id } = await ctx.params;
  const org = (await db.prepare(`SELECT * FROM organizations WHERE id = ?`).get(id)) as Record<string, unknown> | undefined;
  if (!org) return err('Workspace not found', 404);
  const members = (await db
    .prepare(
      `SELECT m.role, m.status AS membership_status, m.created_at AS joined_at,
              u.id, u.name, u.email, u.type, u.title, u.status, u.is_superadmin
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.org_id = ? ORDER BY m.created_at`,
    )
    .all(id)) as Array<Record<string, unknown>>;
  const invoices = (await db
    .prepare(`SELECT id, number AS invoice_number, customer_name, total AS grand_total, status, issue_date AS invoice_date FROM invoices WHERE org_id = ? ORDER BY issue_date DESC LIMIT 10`)
    .all(id)) as Array<Record<string, unknown>>;
  const activity = (await db
    .prepare(`SELECT action, entity, user_name, created_at FROM audit_logs WHERE org_id = ? ORDER BY created_at DESC LIMIT 15`)
    .all(id)) as Array<Record<string, unknown>>;
  return json({ org, members, invoices, activity });
}

/**
 * PATCH /api/admin/orgs/:id — platform controls:
 * { status: 'ACTIVE'|'SUSPENDED' } | { plan } | { trialDays: n } | { onboarded: true }
 */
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

  if (typeof body.status === 'string') {
    if (!canPlatform(g.auth, 'write')) return err('Administrator role required to suspend or reactivate', 403);
    const status = body.status.toUpperCase();
    if (!['ACTIVE', 'SUSPENDED'].includes(status)) return err('status must be ACTIVE or SUSPENDED', 422);
    (await db.prepare('UPDATE organizations SET status = ? WHERE id = ?').run(status, id));
    (await writeAudit({
      orgId: id,
      userId: auth.user.id,
      userName: auth.user.name,
      action: status === 'SUSPENDED' ? 'ORG_SUSPENDED' : 'ORG_REACTIVATED',
      entity: 'organization',
      entityId: id,
    }));
    return json({ ok: true, status });
  }
  if (typeof body.plan !== 'undefined') {
    if (!canPlatform(g.auth, 'billing')) return err('Billing role required to change plans', 403);
    const plan = normalizePlan(body.plan);
    if (!plan) return err('Invalid plan (GO | PLUS | PRO)', 422);
    (await db.prepare('UPDATE organizations SET plan = ? WHERE id = ?').run(plan, id));
    (await writeAudit({ orgId: id, userId: auth.user.id, userName: auth.user.name, action: 'PLAN_SET', entity: 'organization', entityId: id }));
    return json({ ok: true, plan });
  }
  if (typeof body.trialDays === 'number') {
    if (!canPlatform(g.auth, 'billing')) return err('Billing role required to change trials', 403);
    if (body.trialDays < -3650 || body.trialDays > 3650) return err('trialDays out of range', 422);
    const d = new Date();
    d.setDate(d.getDate() + body.trialDays);
    (await db.prepare('UPDATE organizations SET trial_ends_at = ? WHERE id = ?').run(d.toISOString(), id));
    (await writeAudit({ orgId: id, userId: auth.user.id, userName: auth.user.name, action: 'TRIAL_EXTENDED', entity: 'organization', entityId: id }));
    return json({ ok: true, trial_ends_at: d.toISOString() });
  }
  if (body.clearTrial === true) {
    if (!canPlatform(g.auth, 'billing')) return err('Billing role required to change trials', 403);
    (await db.prepare('UPDATE organizations SET trial_ends_at = NULL WHERE id = ?').run(id));
    return json({ ok: true, trial_ends_at: null });
  }
  return err('Nothing to update', 422);
}
