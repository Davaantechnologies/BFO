import { db } from '@/lib/db';
import { json } from '@/lib/api';
import { guardAdmin, platformRole } from '@/lib/admin';

/** Platform-wide operational and sales snapshot for the Super Admin dashboard. */
export async function GET(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;

  const now = new Date();
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const monthStart = day(new Date(now.getFullYear(), now.getMonth(), 1));
  const nextMonth = day(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const yearStart = `${now.getFullYear()}-01-01`;
  const nextYear = `${now.getFullYear() + 1}-01-01`;
  const since30 = day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30));
  const trendStartDate = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const trendStart = day(trendStartDate);
  const issued = `status IN ('SENT','PARTIAL','PAID')`;

  const [orgRows, userRows, plans, invoiceCount, lifetimeBilled, lifetimeCollected, monthBilled, yearBilled, monthPaid, yearPaid, activeUsers30d, signups7, signups30, newUsers30, activeByPlan, activeTrials, expiredTrials, expiringSoon, recentOrgs, trendRows, topWorkspaces, activity] = await Promise.all([
    db.prepare(`SELECT status, COUNT(*) AS n FROM organizations GROUP BY status`).all() as Promise<Array<{ status: string; n: number }>>,
    db.prepare(`SELECT status, COUNT(*) AS n FROM users GROUP BY status`).all() as Promise<Array<{ status: string; n: number }>>,
    db.prepare(`SELECT plan, COUNT(*) AS n FROM organizations GROUP BY plan`).all() as Promise<Array<{ plan: string; n: number }>>,
    db.prepare(`SELECT COUNT(*) AS n FROM invoices WHERE ${issued}`).get() as Promise<{ n: number }>,
    db.prepare(`SELECT COALESCE(SUM(total), 0) AS n FROM invoices WHERE ${issued}`).get() as Promise<{ n: number }>,
    db.prepare(`SELECT COALESCE(SUM(amount_paid), 0) AS n FROM invoices WHERE status != 'CANCELLED'`).get() as Promise<{ n: number }>,
    db.prepare(`SELECT COALESCE(SUM(total), 0) AS n FROM invoices WHERE ${issued} AND issue_date >= ? AND issue_date < ?`).get(monthStart, nextMonth) as Promise<{ n: number }>,
    db.prepare(`SELECT COALESCE(SUM(total), 0) AS n FROM invoices WHERE ${issued} AND issue_date >= ? AND issue_date < ?`).get(yearStart, nextYear) as Promise<{ n: number }>,
    db.prepare(`SELECT COALESCE(SUM(amount_paid), 0) AS n FROM invoices WHERE status != 'CANCELLED' AND issue_date >= ? AND issue_date < ?`).get(monthStart, nextMonth) as Promise<{ n: number }>,
    db.prepare(`SELECT COALESCE(SUM(amount_paid), 0) AS n FROM invoices WHERE status != 'CANCELLED' AND issue_date >= ? AND issue_date < ?`).get(yearStart, nextYear) as Promise<{ n: number }>,
    db.prepare(`SELECT COUNT(DISTINCT s.user_id) AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.status = 'ACTIVE' AND datetime(s.created_at) >= datetime(?) AND datetime(s.expires_at) > datetime('now')`).get(since30) as Promise<{ n: number }>,
    db.prepare(`SELECT COUNT(*) AS n FROM organizations WHERE created_at >= ?`).get(day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7))) as Promise<{ n: number }>,
    db.prepare(`SELECT COUNT(*) AS n FROM organizations WHERE created_at >= ?`).get(since30) as Promise<{ n: number }>,
    db.prepare(`SELECT COUNT(*) AS n FROM users WHERE created_at >= ?`).get(since30) as Promise<{ n: number }>,
    db.prepare(`SELECT plan, COUNT(*) AS n FROM organizations WHERE status = 'ACTIVE' GROUP BY plan`).all() as Promise<Array<{ plan: string; n: number }>>,
    db.prepare(`SELECT COUNT(*) AS n FROM organizations WHERE trial_ends_at IS NOT NULL AND datetime(trial_ends_at) >= datetime('now')`).get() as Promise<{ n: number }>,
    db.prepare(`SELECT COUNT(*) AS n FROM organizations WHERE trial_ends_at IS NOT NULL AND datetime(trial_ends_at) < datetime('now')`).get() as Promise<{ n: number }>,
    db.prepare(`SELECT COUNT(*) AS n FROM organizations WHERE trial_ends_at IS NOT NULL AND datetime(trial_ends_at) >= datetime('now') AND datetime(trial_ends_at) <= datetime(?)`).get(new Date(now.getTime() + 7 * 86400000).toISOString()) as Promise<{ n: number }>,
    db.prepare(`SELECT id, name, email, plan, status, trial_ends_at, created_at FROM organizations ORDER BY created_at DESC LIMIT 8`).all() as Promise<Array<Record<string, unknown>>>,
    db.prepare(`SELECT SUBSTRING(issue_date, 1, 7) AS period, COALESCE(SUM(total), 0) AS billed, COALESCE(SUM(amount_paid), 0) AS collected, COUNT(*) AS invoices FROM invoices WHERE ${issued} AND issue_date >= ? AND issue_date < ? GROUP BY SUBSTRING(issue_date, 1, 7) ORDER BY period`).all(trendStart, nextMonth) as Promise<Array<{ period: string; billed: number; collected: number; invoices: number }>>,
    db.prepare(`SELECT o.id, o.name, o.plan, o.status, COUNT(i.id) AS invoices, COALESCE(SUM(i.total), 0) AS billed, MAX(o.created_at) AS latest_created_at FROM organizations o LEFT JOIN invoices i ON i.org_id = o.id AND i.status IN ('SENT','PARTIAL','PAID') AND i.issue_date >= ? AND i.issue_date < ? GROUP BY o.id, o.name, o.plan, o.status ORDER BY billed DESC, latest_created_at DESC LIMIT 5`).all(monthStart, nextMonth) as Promise<Array<Record<string, unknown>>>,
    db.prepare(`SELECT a.action, a.entity, a.user_name, a.created_at, o.id AS org_id, o.name AS org_name FROM audit_logs a LEFT JOIN organizations o ON o.id = a.org_id ORDER BY a.created_at DESC LIMIT 10`).all() as Promise<Array<Record<string, unknown>>>,
  ]);

  const countBy = (rows: Array<{ status: string; n: number }>, status: string) => Number(rows.find((r) => r.status === status)?.n ?? 0);
  const monthMap = new Map(trendRows.map((r) => [r.period, r]));
  const monthlyTrend = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const row = monthMap.get(key);
    return {
      period: key,
      label: date.toLocaleDateString('en-IN', { month: 'short' }),
      billed: Number(row?.billed ?? 0),
      collected: Number(row?.collected ?? 0),
      invoices: Number(row?.invoices ?? 0),
    };
  });

  return json({
    myRole: platformRole(g.auth),
    orgs: {
      total: orgRows.reduce((a, r) => a + Number(r.n), 0),
      active: countBy(orgRows, 'ACTIVE'),
      suspended: countBy(orgRows, 'SUSPENDED'),
      byPlan: Object.fromEntries(plans.map((p) => [p.plan, Number(p.n)])),
    },
    users: {
      total: userRows.reduce((a, r) => a + Number(r.n), 0),
      active: countBy(userRows, 'ACTIVE'),
      suspended: countBy(userRows, 'SUSPENDED'),
      active30d: Number(activeUsers30d.n ?? 0),
      new30d: Number(newUsers30.n ?? 0),
    },
    trials: { active: Number(activeTrials.n ?? 0), expired: Number(expiredTrials.n ?? 0), expiringSoon: Number(expiringSoon.n ?? 0) },
    revenue: {
      invoices: Number(invoiceCount.n ?? 0),
      total: Number(lifetimeBilled.n ?? 0),
      collected: Number(lifetimeCollected.n ?? 0),
      monthBilled: Number(monthBilled.n ?? 0),
      yearBilled: Number(yearBilled.n ?? 0),
      monthCollectedAgainstInvoices: Number(monthPaid.n ?? 0),
      yearCollectedAgainstInvoices: Number(yearPaid.n ?? 0),
      subscriptionRevenueTracked: false,
    },
    signups: { d7: Number(signups7.n ?? 0), d30: Number(signups30.n ?? 0) },
    activeByPlan: Object.fromEntries(activeByPlan.map((p) => [p.plan, Number(p.n)])),
    monthlyTrend,
    recentOrgs,
    topWorkspaces,
    activity,
  });
}
