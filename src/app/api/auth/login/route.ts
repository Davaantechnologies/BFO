import { db } from '@/lib/db';
import { verifyPassword } from '@/lib/crypto';
import { createSession, destroySession, getAuth } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { json, err, readJson, requireFields, assertSameOrigin } from '@/lib/api';
import { writeAudit } from '@/lib/audit';
import { platformRole } from '@/lib/admin';
import {
  signInWithSupabasePassword,
  verifySupabaseAccessToken,
  setSupabaseSessionCookies,
  signOutSupabaseToken,
} from '@/lib/supabase-auth';
import { isRateLimited, recordAttempt, clearAttempts, clientIp, ipRequestOverLimit } from '@/lib/rate-limit';

const WINDOW_MS = 10 * 60_000;
const FOUNDER_EMAIL = 'shriramdawange.dev@gmail.com';

export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;

  const body = await readJson(req);
  const missing = requireFields(body, ['email', 'password']);
  if (missing) return err(`Missing field: ${missing}`, 422);

  const volRetry = ipRequestOverLimit(req, 'api', 1000, 60_000);
  if (volRetry > 0) return err('Too many requests. Please slow down.', 429, { retryAfterSec: volRetry });

  const ip = clientIp(req);
  const email = String(body.email).trim().toLowerCase().slice(0, 120);
  const emailKey = `login:${ip}:${email}`;
  const ipKey = `loginip:${ip}`;
  const retryAfter = Math.max(isRateLimited(emailKey, 5, WINDOW_MS), isRateLimited(ipKey, 100, WINDOW_MS));
  if (retryAfter > 0) {
    return err('Too many login attempts. Please wait a few minutes and try again.', 429, { retryAfterSec: retryAfter });
  }

  if (process.env.BFO_AUTH_PROVIDER === 'supabase') {
    const session = await signInWithSupabasePassword(email, String(body.password));
    if (!session) {
      recordAttempt(emailKey, WINDOW_MS);
      recordAttempt(ipKey, WINDOW_MS);
      return err('Invalid email or password', 401);
    }

    const identity = await verifySupabaseAccessToken(session.access_token);
    if (!identity || identity.email.toLowerCase() !== email) {
      await signOutSupabaseToken(session.access_token);
      recordAttempt(emailKey, WINDOW_MS);
      recordAttempt(ipKey, WINDOW_MS);
      return err('Invalid email or password', 401);
    }

    await setSupabaseSessionCookies(session);
    let auth = await getAuth();

    // The only self-service platform bootstrap is the verified founder account.
    if (!auth && email === FOUNDER_EMAIL) {
      try {
        await db.prepare('SELECT private.bfo_bootstrap_founder(?) AS id')
          .get(String(identity.user_metadata?.full_name || 'Founder'));
        auth = await getAuth();
      } catch {
        // The bootstrap function deliberately fails closed once an ADMIN exists.
        auth = await getAuth();
      }
    }

    if (!auth) {
      await destroySession();
      return err('This account is not provisioned for BFO. Contact the platform administrator.', 403);
    }
    if (auth.user.email.toLowerCase() !== email) {
      await destroySession();
      return err('Unable to verify this account', 403);
    }

    clearAttempts(emailKey);
    clearAttempts(ipKey);
    if (auth.primaryOrg) {
      await writeAudit({
        orgId: auth.primaryOrg.org_id,
        userId: auth.user.id,
        userName: auth.user.name,
        action: 'LOGIN',
        entity: 'supabase_auth_session',
      });
    }

    return json({
      ok: true,
      superadmin: platformRole(auth) !== null,
      user: { id: auth.user.id, name: auth.user.name, email: auth.user.email, type: auth.user.type },
      org: auth.primaryOrg,
    });
  }

  // Non-production compatibility path for local smoke tests. Production
  // instrumentation refuses to start unless BFO_AUTH_PROVIDER=supabase.
  await ensureSeeded();
  const user = (await db
    .prepare('SELECT id, name, email, password_hash, type, status, is_superadmin, platform_role FROM users WHERE lower(email) = lower(?)')
    .get(String(body.email).trim())) as
    | { id: string; name: string; email: string; password_hash: string; type: string; status: string; is_superadmin?: number; platform_role?: string | null }
    | undefined;

  if (!user || !verifyPassword(String(body.password), user.password_hash)) {
    recordAttempt(emailKey, WINDOW_MS);
    recordAttempt(ipKey, WINDOW_MS);
    return err('Invalid email or password', 401);
  }
  clearAttempts(emailKey);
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
    await writeAudit({ orgId: membership.org_id, userId: user.id, userName: user.name, action: 'LOGIN', entity: 'session' });
  }
  return json({
    ok: true,
    superadmin: platformRole({ user }) !== null,
    user: { id: user.id, name: user.name, email: user.email, type: user.type },
    org: membership ?? null,
  });
}
