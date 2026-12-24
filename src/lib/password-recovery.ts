export const BFO_PASSWORD_RECOVERY_COOKIE = 'bfo_password_recovery';
export const PASSWORD_RECOVERY_TTL_SECONDS = 15 * 60;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;

/**
 * Construct a fixed, same-origin redirect for Supabase recovery emails.
 * The redirect is never accepted from a client request, preventing open
 * redirects and ensuring that recovery links return only to BFO.
 */
export function passwordRecoveryRedirectUrl(requestUrl: string): string {
  const configuredOrigin = process.env.BFO_APP_ORIGIN?.trim();
  const requestOrigin = new URL(requestUrl).origin;
  const origin = configuredOrigin || requestOrigin;
  const parsed = new URL(origin);

  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('BFO_APP_ORIGIN must contain only the application origin');
  }
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new Error('BFO password recovery requires an HTTPS application origin');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Unsupported BFO application origin');
  }

  return new URL('/reset-password', parsed.origin).toString();
}

export function isValidRecoveryPassword(value: unknown): value is string {
  return typeof value === 'string' &&
    value.length >= PASSWORD_MIN_LENGTH &&
    value.length <= PASSWORD_MAX_LENGTH &&
    value.trim().length > 0;
}

export function normalizeRecoveryEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/**
 * Supabase token hashes are opaque one-time credentials. Keep validation
 * deliberately structural; Supabase remains the authority on validity.
 */
export function isValidRecoveryTokenHash(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 20 && value.length <= 512 &&
    /^[A-Za-z0-9_-]+$/.test(value);
}
