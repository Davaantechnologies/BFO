import { db, tx } from '@/lib/db';
import { json, err, readJson } from '@/lib/api';
import { guardAdmin, canPlatform } from '@/lib/admin';
import { newId, newToken, hashPassword } from '@/lib/crypto';
import { normalizePlan } from '@/lib/plans';
import { ensureAccounts } from '@/lib/accounting';
import { writeAudit } from '@/lib/audit';
import { createSupabaseAuthUser, deleteSupabaseAuthUser } from '@/lib/supabase-admin';

/**
 * GET /api/admin/orgs?q=&status= — every tenant with operational rollups.
 * POST /api/admin/orgs — create a tenant and, when needed, its owner account.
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
    return [o.name, o.legal_name, o.email, o.id].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
  });
  return json({ orgs: filtered });
}

export async function POST(req: Request) {
  const g = await guardAdmin(req);
  if (g instanceof Response) return g;
  if (!canPlatform(g.auth, 'write')) return err('Administrator role required to create tenants', 403);

  const body = await readJson(req);
  const name = String(body.name || '').trim().slice(0, 120);
  const ownerEmail = String(body.ownerEmail || '').trim().toLowerCase();
  const ownerNameInput = String(body.ownerName || '').trim().slice(0, 80);
  const requestedPlan = String(body.plan || 'GO').toUpperCase();
  const plan = normalizePlan(requestedPlan);
  const trialDays = Number(body.trialDays ?? 30);

  if (name.length < 2) return err('Workspace name must contain at least 2 characters', 422);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) return err('Enter a valid owner email address', 422);
  if (!plan || !['GO', 'PLUS', 'PRO'].includes(requestedPlan)) return err('Plan must be GO, PLUS or PRO', 422);
  if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 365) return err('Trial days must be between 0 and 365', 422);

  const existingOwner = (await db.prepare(
    `SELECT id, name, email, status, auth_user_id FROM users WHERE lower(email) = ?`,
  ).get(ownerEmail)) as { id: string; name: string; email: string; status: string; auth_user_id?: string | null } | undefined;
  if (existingOwner?.status === 'SUSPENDED') return err('The selected owner account is suspended. Reactivate it first.', 422);

  const useSupabaseAuth = process.env.BFO_AUTH_PROVIDER === 'supabase';
  const ownerId = existingOwner?.id ?? newId('usr');
  const ownerName = existingOwner?.name ?? (ownerNameInput || ownerEmail.split('@')[0]).replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  let temporaryPassword: string | null = null;
  let ownerAuthUserId = existingOwner?.auth_user_id ?? null;
  let createdAuthUserId: string | null = null;

  if (!existingOwner || (useSupabaseAuth && !ownerAuthUserId)) {
    temporaryPassword = `bfo-${newToken().slice(0, 16)}`;
    if (useSupabaseAuth) {
      try {
        const authUser = await createSupabaseAuthUser({ email: ownerEmail, password: temporaryPassword, name: ownerName });
        ownerAuthUserId = authUser.id;
        createdAuthUserId = authUser.id;
      } catch (e) {
        return err((e as Error).message || 'Could not create the owner Auth account', 503);
      }
    }
  }

  const orgId = newId('org');
  const trialEnds = trialDays > 0 ? new Date(Date.now() + trialDays * 86400000).toISOString() : null;

  try {
    await tx(async () => {
      if (!existingOwner) {
        await db.prepare(
          `INSERT INTO users (id, name, email, password_hash, type, auth_user_id) VALUES (?, ?, ?, ?, 'BUSINESS', ?)`,
        ).run(ownerId, ownerName, ownerEmail, hashPassword(temporaryPassword!), ownerAuthUserId);
      } else if (useSupabaseAuth && !existingOwner.auth_user_id && ownerAuthUserId) {
        await db.prepare('UPDATE users SET auth_user_id = ? WHERE id = ? AND auth_user_id IS NULL')
          .run(ownerAuthUserId, ownerId);
      }
      await db.prepare(
        `INSERT INTO organizations (id, name, legal_name, email, plan, status, trial_ends_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      ).run(orgId, name, name, ownerEmail, plan, trialEnds);
      await db.prepare(
        `INSERT INTO memberships (id, user_id, org_id, role, status) VALUES (?, ?, ?, 'OWNER', 'ACTIVE')`,
      ).run(newId('mem'), ownerId, orgId);
      await ensureAccounts(orgId);
      await db.prepare(
        `INSERT INTO warehouses (id, org_id, name, location, is_default) VALUES (?, ?, 'Main Warehouse', 'Default', 1)`,
      ).run(newId('wh'), orgId);
    });
  } catch (e) {
    if (createdAuthUserId) {
      try { await deleteSupabaseAuthUser(createdAuthUserId); }
      catch (cleanupError) { console.error('[bfo] Auth rollback failed after workspace creation error:', cleanupError); }
    }
    return err((e as Error).message || 'Could not create workspace', 422);
  }

  await writeAudit({
    orgId,
    userId: g.auth.user.id,
    userName: g.auth.user.name,
    action: 'WORKSPACE_CREATED_BY_PLATFORM',
    entity: 'organization',
    entityId: orgId,
    details: { name, owner: ownerEmail, plan, trialDays, ownerAccountCreated: Boolean(temporaryPassword) },
  });
  return json({
    ok: true,
    orgId,
    name,
    owner: { id: ownerId, name: ownerName, email: ownerEmail },
    plan,
    trialEnds,
    accountCreated: Boolean(temporaryPassword),
    temporaryPassword,
  }, 201);
}
