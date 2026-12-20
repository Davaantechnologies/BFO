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
    trials: { active: activeTrials.n, expired: expiredTrials.n },
    revenue: { invoices: invoices.n, total: invoiceValue.n },
    recentOrgs,
  });
}
