import { db, tx } from '@/lib/db';
import { hashPassword, newId } from '@/lib/crypto';
import { createSession } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { json, err, readJson, requireFields, assertSameOrigin } from '@/lib/api';
import { ensureAccounts } from '@/lib/accounting';
import { isValidGstin, STATE_CODES } from '@/lib/gst';
import { writeAudit } from '@/lib/audit';
import { isRateLimited, recordAttempt, clientIp, ipRequestOverLimit } from '@/lib/rate-limit';

function addDays(d: Date, days: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
}

export async function POST(req: Request) {
  if (process.env.BFO_AUTH_PROVIDER === 'supabase') {
    return err('BFO is invite-only during the secured production rollout. Public registration is disabled.', 403);
  }
  const originError = assertSameOrigin(req);
  if (originError) return originError;
  await ensureSeeded();
  const body = await readJson(req);
  const volRetry = ipRequestOverLimit(req, 'api', 1000, 60_000);
  if (volRetry > 0) return err('Too many requests. Please slow down.', 429, { retryAfterSec: volRetry });

  const ip = clientIp(req);
  const regKey = `register:${ip}`;
  const retryAfter = isRateLimited(regKey, 20, 60 * 60_000);
  if (retryAfter > 0) {
    return err('Too many signup attempts. Please wait and try again.', 429, { retryAfterSec: retryAfter });
  }
  recordAttempt(regKey, 60 * 60_000);
  const missing = requireFields(body, ['name', 'email', 'password', 'orgName']);
  if (missing) return err(`Missing field: ${missing}`, 422);
  const email = String(body.email).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter a valid email address', 422);
  if (String(body.password).length < 8) return err('Password must be at least 8 characters', 422);

  const gstin = String(body.gstin || '').toUpperCase().trim() || null;
  if (gstin && !isValidGstin(gstin)) return err('GSTIN format is invalid', 422);
  const stateCode = gstin ? gstin.slice(0, 2) : String(body.stateCode || '27');
  const stateName = STATE_CODES[stateCode] || 'Maharashtra';

  const existing = (await db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email));
  if (existing) return err('An account with this email already exists', 409);

  const userId = newId('usr');
  const orgId = newId('org');
  try {
    await tx(async () => {
      (await db.prepare(
        'INSERT INTO users (id, name, email, password_hash, type, title) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(userId, String(body.name).trim(), email, hashPassword(String(body.password)), 'BUSINESS', 'Owner'));
      // New workspaces start a1-month free trial (no card required) and the
      // onboarding wizard (onboarded_at set when the wizard is completed).
      (await db.prepare(
        `INSERT INTO organizations (id, name, legal_name, gstin, pan, address, state_code, state_name, email, phone, trial_ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        orgId,
        String(body.orgName).trim(),
        String(body.legalName || body.orgName).trim(),
        gstin,
        gstin ? gstin.slice(2, 12) : null,
        String(body.address || '') || null,
        stateCode,
        stateName,
        email,
        String(body.phone || '') || null,
        addDays(new Date(), 30).toISOString(),
      ));
      (await db.prepare('INSERT INTO memberships (id, user_id, org_id, role) VALUES (?, ?, ?, ?)').run(
        newId('mem'),
        userId,
        orgId,
        'OWNER',
      ));
      (await ensureAccounts(orgId));
      // starter warehouse
      (await db.prepare(
        'INSERT INTO warehouses (id, org_id, name, location, is_default) VALUES (?, ?, ?, ?, 1)',
      ).run(newId('wh'), orgId, 'Main Warehouse', String(body.address || 'Default') || 'Default'));
    });
  } catch (e) {
    return err(`Could not create account: ${(e as Error).message}`, 500);
  }

  await createSession(userId);
  (await writeAudit({ orgId, userId, userName: String(body.name), action: 'WORKSPACE_CREATED', entity: 'organization', entityId: orgId }));
  return json({ ok: true, orgId }, 201);
}
