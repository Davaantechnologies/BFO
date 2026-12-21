/**
 * Read only the JWT expiry for refresh scheduling.
 *
 * This value is deliberately NOT used to authenticate or authorize a request.
 * The server still validates the access token against Supabase Auth before
 * using its subject to establish PostgreSQL RLS context.
 */
export function readJwtExpirySeconds(token: string | null | undefined): number | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as { exp?: unknown };
    const exp = Number(claims.exp);
    return Number.isFinite(exp) && exp > 0 ? exp : null;
  } catch {
    return null;
  }
}

/** Refresh early enough to avoid an access-token expiry during a request. */
export function shouldRefreshSupabaseAccessToken(
  token: string | null | undefined,
  nowMs = Date.now(),
  skewMs = 90_000,
): boolean {
  const exp = readJwtExpirySeconds(token);
  return exp === null || exp * 1000 <= nowMs + skewMs;
}
