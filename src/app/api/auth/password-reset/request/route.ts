import { assertSameOrigin, err, json, readJson } from '@/lib/api';
import { getSupabaseAuthConfig } from '@/lib/supabase-auth-constants';
import { isRateLimited, recordAttempt, clientIp, ipRequestOverLimit } from '@/lib/rate-limit';
import { normalizeRecoveryEmail, passwordRecoveryRedirectUrl } from '@/lib/password-recovery';

const WINDOW_MS = 15 * 60_000;
const GENERIC_RESPONSE = {
  ok: true,
  message: 'If an account exists for that email address, a password reset link will be sent shortly.',
};

export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;

  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') {
    return err('Password recovery is unavailable until Supabase Auth is enabled.', 503);
  }

  const config = getSupabaseAuthConfig();
  if (!config) return err('Password recovery is temporarily unavailable. Please try again later.', 503);

  const body = await readJson(req);
  const email = normalizeRecoveryEmail(body.email);
  if (!email) return err('Enter a valid email address.', 422);

  const ipRetry = ipRequestOverLimit(req, 'password-reset', 12, 15 * 60_000);
  if (ipRetry > 0) {
    return err('Too many password reset requests. Please wait and try again.', 429, { retryAfterSec: ipRetry });
  }

  const ip = clientIp(req);
  const emailKey = `password-reset-email:${ip}:${email}`;
  const retryAfter = isRateLimited(emailKey, 3, WINDOW_MS);
  if (retryAfter > 0) {
    return err('Too many password reset requests. Please wait and try again.', 429, { retryAfterSec: retryAfter });
  }
  recordAttempt(emailKey, WINDOW_MS);

  let redirectTo: string;
  try {
    redirectTo = passwordRecoveryRedirectUrl(req.url);
  } catch {
    return err('Password recovery is not configured correctly. Please contact support.', 503);
  }

  try {
    const response = await fetch(
      `${config.url}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`,
      {
        method: 'POST',
        headers: {
          apikey: config.publishableKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email }),
        cache: 'no-store',
      },
    );

    // Do not disclose whether an account exists. Supabase normally returns a
    // successful response for unknown addresses. Provider failures use a
    // generic service error rather than claiming that an email was sent.
    if (!response.ok) {
      return err('We could not process the reset request right now. Please try again later.', 503);
    }
    return json(GENERIC_RESPONSE);
  } catch {
    return err('Password recovery is temporarily unavailable. Please try again later.', 503);
  }
}
