/**
 * In Supabase Auth mode, a BFO users row is not a login credential.
 * It must be linked to a verified Auth UUID before it can be granted a
 * workspace membership. This prevents legacy local-password creation paths
 * from silently provisioning accounts that can never sign in.
 */
export function hasRequiredAuthIdentity(
  authProvider: string | undefined,
  profile: { auth_user_id?: string | null } | null | undefined,
): boolean {
  if (authProvider !== 'supabase') return true;
  return typeof profile?.auth_user_id === 'string' && profile.auth_user_id.trim().length > 0;
}

export const SUPABASE_AUTH_INVITE_NOT_READY =
  'This account does not yet have a linked Supabase Auth identity. Secure email invitations are not enabled in this release. Ask the platform administrator to provision and link the account first.';
