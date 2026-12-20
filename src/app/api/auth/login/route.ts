import { db } from '@/lib/db';
import { verifyPassword, newId } from '@/lib/crypto';
import { createSession } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { json, err, readJson, requireFields, assertSameOrigin } from '@/lib/api';
import { writeAudit } from '@/lib/audit';
import { platformRole } from '@/lib/admin';
import { isRateLimited, recordAttempt, clearAttempts, clientIp, ipRequestOverLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;
  await ensureSeeded();
  const body = await readJson(req);
  const missing = requireFields(body, ['email', 'password']);
  if (missing) return err(`Missing field: ${missing}`, 422);

  // Flood protection: total request volume per IP (failure limits are below).
  const volRetry = ipRequestOverLimit(req, 'api', 1000, 60_000);
  if (volRetry > 0) return err('Too many requests. Please slow down.', 429, { retryAfterSec: volRetry });

  // Brute-force protection: failures are counted per (IP, email) and per IP.
  const ip = clientIp(req);
  const emailKey = `login:${ip}:${String(body.email).trim().toLowerCase().slice(0, 120)}`;
  const ipKey = `loginip:${ip}`;
  const WINDOW_MS = 10 * 60_000;
  const retryAfter = Math.max(isRateLimited(emailKey, 5, WINDOW_MS), isRateLimited(ipKey, 100, WINDOW_MS));
  if (retryAfter > 0) {
    return err('Too many login attempts. Please wait a few minutes and try again.', 429, { retryAfterSec: retryAfter });
  }

  const user = (await db
    .prepare('SELECT id, name, email, password_hash, type, status, is_superadmin, platform_role FROM users WHERE lower(email) = lower(?)')
    .get(String(body.email).trim())) as
    | { id: string; name: string; email: string; password_hash: string; type: string; status: string }
    | undefined;
  if (!user || !verifyPassword(String(body.password), user.password_hash)) {
    recordAttempt(emailKey, WINDOW_MS);
    recordAttempt(ipKey, WINDOW_MS);
    return err('Invalid email or password', 401);
  }
  clearAttempts(emailKey); // successful login resets the per-email window
  if (user.status === 'SUSPENDED') {
    return err('This account has been suspended. Contact support@gensolutions.in.', 403);
  }

  await createSession(user.id);
  const membership = (await db
    .prepare(
      `SELECT m.org_id, m.role, o.name AS org_name FROM memberships m
       JOIN organizations o ON o.id = m.org_id WHERE m.user_id = ? AND m.status = 'ACTIVE' LIMIT 1`,
    )
    .get(user.id)) as { org_id: string; role: string; org_name: string } | undefined;
  if (membership) {
    (await writeAudit({
      orgId: membership.org_id,
      userId: user.id,
      userName: user.name,
      action: 'LOGIN',
      entity: 'session',
    }));
  }
  return json({
    ok: true,
    // Platform admins land on /admin after login; merchants on /dashboard.
    superadmin: platformRole({ user }) !== null,
    user: { id: user.id, name: user.name, email: user.email, type: user.type },
    org: membership ?? null,
  });
}
