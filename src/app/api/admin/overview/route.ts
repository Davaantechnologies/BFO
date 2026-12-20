import { db } from '@/lib/db';
import { json } from '@/lib/api';
import { guardAdmin } from '@/lib/admin';

/** GET /api/admin/overview — platform-wide stats for the superadmin dashboard. */
export async function GET(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;

  const orgs = (await db.prepare(`SELECT status, COUNT(*) AS n FROM organizations GROUP BY status`).all()) as Array<{
    status: string;
    n: number;
  }>;
  const users = (await db.prepare(`SELECT status, COUNT(*) AS n FROM users GROUP BY status`).all()) as Array<{
    status: string;
    n: number;
  }>;
  const plans = (await db.prepare(`SELECT plan, COUNT(*) AS n FROM organizations GROUP BY plan`).all()) as Array<{
    plan: string;
    n: number;
  }>;
  // "Issued" = SENT | PARTIAL | PAID: DRAFT has not been billed yet and
  // CANCELLED never counts. This drives both the count and the ₹ billed figure.
  const ISSUED = `status IN ('SENT','PARTIAL','PAID')`;
  const invoices = (await db
    .prepare(`SELECT COUNT(*) AS n FROM invoices WHERE ${ISSUED}`)
    .get()) as { n: number };
  const invoiceValue = (await db
    .prepare(`SELECT COALESCE(SUM(total), 0) AS n FROM invoices WHERE ${ISSUED}`)
    .get()) as { n: number };
  // trial_ends_at is stored as ISO-8601 ('…THH:MM:SS.sssZ'); datetime() on both
  // sides normalises to 'YYYY-MM-DD HH:MM:SS' so same-day comparisons are exact.
  const activeTrials = (await db
    .prepare(`SELECT COUNT(*) AS n FROM organizations WHERE trial_ends_at IS NOT NULL AND datetime(trial_ends_at) >= datetime('now')`)
    .get()) as { n: number };
  const expiredTrials = (await db
    .prepare(`SELECT COUNT(*) AS n FROM organizations WHERE trial_ends_at IS NOT NULL AND datetime(trial_ends_at) < datetime('now')`)
    .get()) as { n: number };
  const recentOrgs = (await db
    .prepare(`SELECT id, name, plan, status, trial_ends_at, created_at FROM organizations ORDER BY created_at DESC LIMIT 8`)
    .all()) as Array<Record<string, unknown>>;
  // Growth: signups in the last 7/30 days (datetime(?) normalises the bound ISO param).
  const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const signups7 = (await db
    .prepare(`SELECT COUNT(*) AS n FROM organizations WHERE datetime(created_at) >= datetime(?)`)
    .get(since7)) as { n: number };
  const signups30 = (await db
    .prepare(`SELECT COUNT(*) AS n FROM organizations WHERE datetime(created_at) >= datetime(?)`)
    .get(since30)) as { n: number };
  // Payments actually collected against issued invoices (per-tenant invoice payments).
  const collected = (await db
    .prepare(`SELECT COALESCE(SUM(amount_paid), 0) AS n FROM invoices`)
    .get()) as { n: number };
  // Active workspaces by plan → MRR estimate (list prices; real revenue arrives with Razorpay).
  const activeByPlan = (await db
    .prepare(`SELECT plan, COUNT(*) AS n FROM organizations WHERE status = 'ACTIVE' GROUP BY plan`)
    .all()) as Array<{ plan: string; n: number }>;
  // Trials ending within 7 days (conversion runway).
  const soon7 = new Date(Date.now() + 7 * 86400000).toISOString();
  const expiringSoon = (await db
    .prepare(
      `SELECT COUNT(*) AS n FROM organizations
       WHERE trial_ends_at IS NOT NULL AND datetime(trial_ends_at) >= datetime('now') AND datetime(trial_ends_at) <= datetime(?)`,
    )
    .get(soon7)) as { n: number };

  const countBy = (rows: Array<{ status: string; n: number }>, status: string) =>
    rows.find((r) => r.status === status)?.n ?? 0;

  return json({
    orgs: {
      total: orgs.reduce((a, r) => a + r.n, 0),
      active: countBy(orgs, 'ACTIVE'),
      suspended: countBy(orgs, 'SUSPENDED'),
      byPlan: Object.fromEntries(plans.map((p) => [p.plan, p.n])),
    },
    users: {
      total: users.reduce((a, r) => a + r.n, 0),
      active: countBy(users, 'ACTIVE'),
      suspended: countBy(users, 'SUSPENDED'),
    },
    trials: { active: activeTrials.n, expired: expiredTrials.n, expiringSoon: expiringSoon.n },
    revenue: { invoices: invoices.n, total: invoiceValue.n, collected: collected.n },
    signups: { d7: signups7.n, d30: signups30.n },
    activeByPlan: Object.fromEntries(activeByPlan.map((p) => [p.plan, p.n])),
    recentOrgs,
  });
}
