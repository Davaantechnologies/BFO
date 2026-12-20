/**
 * In-memory fixed-window rate limiter for auth endpoints.
 *
 * Suitable for a single-instance deployment (e.g. one Heroku Basic dyno).
 * Buckets are per-process: a restart clears them, and multiple instances would
 * not share state — acceptable for the pilot; a shared store (Supabase table)
 * is the documented upgrade path in docs/SECURITY_AUDIT.md.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 50_000;

function sweep(now: number): void {
  if (buckets.size < MAX_KEYS) return;
  for (const [k, b] of buckets) {
    if (b.resetAt <= now) buckets.delete(k);
  }
}

/** Read-only check: returns retryAfterSec > 0 when the key is over its limit. */
export function isRateLimited(key: string, limit: number, windowMs: number): number {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) return 0;
  if (b.count >= limit) return Math.max(1, Math.ceil((b.resetAt - now) / 1000));
  return 0;
}

/** Record one attempt against the key (creates/extends a fixed window). */
export function recordAttempt(key: string, windowMs: number): void {
  const now = Date.now();
  sweep(now);
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  b.count += 1;
}

/** Clear attempts for a key (e.g. after a successful login). */
export function clearAttempts(key: string): void {
  buckets.delete(key);
}

/**
 * Per-IP request-volume check for a shared window: returns retryAfterSec > 0
 * when the IP already exceeded `limit` requests in `windowMs`, otherwise
 * counts this request and returns 0. Use at the top of hot/expensive routes
 * (guard, auth, AI) as flood protection — generous limits so legitimate
 * users never notice; the failure-attempt limits above are the strict ones.
 */
export function ipRequestOverLimit(req: Request, keyPrefix: string, limit: number, windowMs: number): number {
  const ip = clientIp(req);
  const key = `${keyPrefix}:${ip}`;
  const retry = isRateLimited(key, limit, windowMs);
  if (retry > 0) return retry;
  recordAttempt(key, windowMs);
  return 0;
}

/** First X-Forwarded-For entry (set by the hosting router), else 'unknown'. */
export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim().slice(0, 64) || 'unknown';
  return 'unknown';
}
