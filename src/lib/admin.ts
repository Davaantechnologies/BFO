import { getAuth, isSuperadmin } from './auth';
import { assertSameOrigin, err } from './api';

/**
 * Platform (internal team) access for /api/admin/*.
 *
 * Tiers — the founder switch (users.is_superadmin=1 or BFO_SUPERADMIN_EMAILS)
 * always maps to ADMIN; finer tiers are stored in users.platform_role:
 *   ADMIN   — full platform control (suspend, plans, team, everything)
 *   BILLING — plan & trial management only
 *   SUPPORT — read-only across workspaces (diagnostics, no mutations)
 *
 * Admin APIs are not tenant-scoped: they operate across every workspace and
 * are protected by platform access instead of org membership/roles.
 */
export type PlatformRole = 'ADMIN' | 'SUPPORT' | 'BILLING';

const PLATFORM_ROLES: PlatformRole[] = ['ADMIN', 'SUPPORT', 'BILLING'];

export function platformRole(auth: {
  user: { email: string; is_superadmin?: number; platform_role?: string | null };
}): PlatformRole | null {
  if (isSuperadmin(auth)) return 'ADMIN';
  const r = String(auth.user.platform_role || '').toUpperCase();
  return (PLATFORM_ROLES as string[]).includes(r) ? (r as PlatformRole) : null;
}

/** True when the actor may perform a platform mutation of the given tier. */
export function canPlatform(
  auth: { user: { email: string; is_superadmin?: number; platform_role?: string | null } },
  tier: 'write' | 'billing',
): boolean {
  const role = platformRole(auth);
  if (!role) return false;
  if (tier === 'billing') return role === 'ADMIN' || role === 'BILLING';
  return role === 'ADMIN';
}

/** Platform guard: any internal-team role may read; mutations check canPlatform. */
export async function guardAdmin(req: Request): Promise<{ auth: NonNullable<Awaited<ReturnType<typeof getAuth>>> } | Response> {
  const sameOriginError = assertSameOrigin(req);
  if (sameOriginError) return sameOriginError;
  const auth = await getAuth();
  if (!auth) return err('Not authenticated', 401);
  if (!platformRole(auth)) return err('Platform team access required', 403);
  return { auth };
}

export { isSuperadmin };
