import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { ensureSignals } from '@/lib/notifications';

export const runtime = 'nodejs';

/** GET /api/notifications — unread count + recent items (runs lazy signals). */
export async function GET(req: Request) {
  const ctx = await guard(req);
  if (ctx instanceof Response) return ctx;

  (await ensureSignals(ctx.orgId));

  const notifications = (await db
    .prepare(
      `SELECT id, type, title, body, link, read_at, created_at FROM notifications
       WHERE org_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 25`,
    )
    .all(ctx.orgId)) as Array<Record<string, unknown>>;
  const unread = notifications.filter((n) => !n.read_at).length;
  return json({ notifications, unread });
}

/** POST /api/notifications — { id } marks one read, { all: true } marks all. */
export async function POST(req: Request) {
  const ctx = await guard(req);
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);

  if (b.all === true) {
    (await db.prepare('UPDATE notifications SET read_at = datetime(\'now\') WHERE org_id = ? AND read_at IS NULL').run(
      ctx.orgId,
    ));
    return json({ ok: true });
  }

  const id = String(b.id || '');
  if (!id) return err('Notification id required', 422);
  const res = (await db
    .prepare('UPDATE notifications SET read_at = datetime(\'now\') WHERE id = ? AND org_id = ? AND read_at IS NULL')
    .run(id, ctx.orgId));
  if (res.changes === 0) {
    const exists = (await db
      .prepare('SELECT id FROM notifications WHERE id = ? AND org_id = ?')
      .get(id, ctx.orgId));
    if (!exists) return err('Notification not found', 404);
  }
  return json({ ok: true });
}
