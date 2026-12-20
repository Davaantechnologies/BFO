import { db } from '@/lib/db';
import { json, err } from '@/lib/api';
import { guardAdmin } from '@/lib/admin';

/**
 * GET /api/admin/orgs?q=&status= — every client workspace with members,
 * invoice activity and trial state. The core "all client credentials/data
 * visible cross-tenant" view for the superadmin.
 */
export async function GET(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const status = searchParams.get('status') || '';

  const orgs = (await db
    .prepare(
      `SELECT o.id, o.name, o.legal_name, o.email, o.phone, o.plan, o.status,
              o.trial_ends_at, o.onboarded_at, o.created_at,
              (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'ACTIVE') AS members,
              (SELECT COUNT(*) FROM invoices i WHERE i.org_id = o.id) AS invoices,
              (SELECT COUNT(*) FROM products p WHERE p.org_id = o.id) AS products,
              (SELECT COUNT(*) FROM users u JOIN memberships m2 ON m2.user_id = u.id
                 WHERE m2.org_id = o.id AND u.status = 'SUSPENDED') AS suspended_members,
              (SELECT COALESCE(SUM(i2.total), 0) FROM invoices i2
                 WHERE i2.org_id = o.id AND i2.status IN ('SENT','PARTIAL','PAID')) AS billed,
              (SELECT COALESCE(SUM(i3.amount_paid), 0) FROM invoices i3 WHERE i3.org_id = o.id) AS collected
       FROM organizations o
       ORDER BY o.created_at DESC`,
    )
    .all()) as Array<Record<string, unknown>>;

  const filtered = orgs.filter((o) => {
    if (status && String(o.status) !== status) return false;
    if (!q) return true;
    return [o.name, o.legal_name, o.email, o.id]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });
  return json({ orgs: filtered });
}
