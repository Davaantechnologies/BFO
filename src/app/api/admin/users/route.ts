import { db } from '@/lib/db';
import { json } from '@/lib/api';
import { guardAdmin } from '@/lib/admin';

/** GET /api/admin/users?q= — every account on the platform with org memberships. */
export async function GET(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase();

  const users = (await db
    .prepare(
      `SELECT u.id, u.name, u.email, u.type, u.title, u.status, u.is_superadmin, u.platform_role, u.created_at,
              (SELECT GROUP_CONCAT(o.name, ', ') FROM memberships m
                 JOIN organizations o ON o.id = m.org_id WHERE m.user_id = u.id) AS orgs,
              (SELECT COUNT(*) FROM memberships m WHERE m.user_id = u.id) AS org_count
       FROM users u ORDER BY u.created_at DESC`,
    )
    .all()) as Array<Record<string, unknown>>;
  const filtered = q
    ? users.filter((u) => [u.name, u.email, u.orgs].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
    : users;
  return json({ users: filtered });
}
