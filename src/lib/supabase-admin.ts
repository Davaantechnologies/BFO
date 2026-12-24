// Server-only helper. Import only from trusted route handlers; never from client components.
import { getSupabaseAuthConfig } from './supabase-auth-constants';

export interface SupabaseAdminUser {
  id: string;
  email: string;
}

function getAdminConfig(): { url: string; secretKey: string } {
  const auth = getSupabaseAuthConfig();
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();

  if (!auth?.url || !secretKey) {
    throw new Error(
      'Supabase user provisioning is not configured. Add SUPABASE_SECRET_KEY to the BFO server environment and redeploy.',
    );
  }

  return { url: auth.url, secretKey };
}

function adminApiHeaders(secretKey: string, json = false): Record<string, string> {
  const headers: Record<string, string> = { apikey: secretKey };
  if (json) headers['content-type'] = 'application/json';
  // New sb_secret_ keys are API keys, not JWTs. Supabase requires them in
  // apikey only; putting one in Authorization: Bearer makes Auth treat it as
  // a user JWT and can cause HTTP 401. Legacy service_role keys remain JWTs.
  if (!secretKey.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${secretKey}`;
  }
  return headers;
}

async function readSafeError(response: Response): Promise<string> {
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  const message = String(body.msg || body.message || body.error_description || body.error || '');
  if (response.status === 401) {
    return 'Supabase rejected the Admin API key (HTTP 401). Confirm SUPABASE_SECRET_KEY belongs to the same project as NEXT_PUBLIC_SUPABASE_URL.';
  }
  if (response.status === 409 || response.status === 422 || /already registered|already exists|duplicate/i.test(message)) {
    return 'A Supabase Auth account with this email already exists. Link that existing identity before creating another account.';
  }
  return `Supabase account provisioning failed (HTTP ${response.status}). Check the Supabase Auth logs.`;
}

/** Create an email/password identity from a trusted server route only. */
export async function createSupabaseAuthUser(input: {
  email: string;
  password: string;
  name: string;
}): Promise<SupabaseAdminUser> {
  const { url, secretKey } = getAdminConfig();
  const response = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminApiHeaders(secretKey, true),
    body: JSON.stringify({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      email_confirm: true,
      user_metadata: { name: input.name, full_name: input.name },
    }),
    cache: 'no-store',
  });

  if (!response.ok) throw new Error(await readSafeError(response));
  const user = await response.json() as SupabaseAdminUser;
  if (!user?.id || !user.email) {
    throw new Error('Supabase created an incomplete Auth user record. Check Supabase Auth logs.');
  }
  return { id: user.id, email: user.email };
}

/** Compensate a failed BFO database transaction after creating an Auth user. */
export async function deleteSupabaseAuthUser(userId: string): Promise<void> {
  if (!userId) return;
  const { url, secretKey } = getAdminConfig();
  const response = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: adminApiHeaders(secretKey),
    cache: 'no-store',
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Could not roll back the unlinked Supabase Auth user (HTTP ${response.status}).`);
  }
}
