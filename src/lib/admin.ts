import { getAuth } from './auth';
import { assertSameOrigin, err } from './api';

/**
 * Platform (superadmin) guard for /api/admin/*.
 * Admin APIs are not tenant-scoped: they operate across every workspace and
 * are protected by the SUPERADMIN flag instead of org membership/roles.
 * Env fallback: BFO_SUPERADMIN_EMAILS (comma-separated) promotes accounts
 * without touching the database.
 */
export async function guardAdmin(req: Request): Promise<{ auth: NonNullable<Awaited<ReturnType<typeof getAuth>>> } | Response> {
  const sameOriginError = assertSameOrigin(req);
  if (sameOriginError) return sameOriginError;
  const auth = await getAuth();
  if (!auth) return err('Not authenticated', 401);
  if (!isSuperadmin(auth)) return err('Platform administrator access required', 403);
  return { auth };
}

export function isSuperadmin(auth: { user: { email: string; is_superadmin?: number } }): boolean {
  if (auth.user.is_superadmin === 1) return true;
  const envList = (process.env.BFO_SUPERADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return envList.includes(auth.user.email.toLowerCase());
}
