import { ipRequestOverLimit } from '@/lib/rate-limit';
import { db } from './db';
import { getAuth, resolveOrgId, roleFor, isSuperadmin, type AuthContext } from './auth';
import { can, type Action, type Role } from './rbac';

const PRIVATE_API_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  Pragma: 'no-cache',
};

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: PRIVATE_API_HEADERS });
}

export function err(message: string, status = 400, extra?: Record<string, unknown>): Response {
  return Response.json({ error: message, ...extra }, { status, headers: PRIVATE_API_HEADERS });
}

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface ReqCtx {
  auth: AuthContext;
  orgId: string;
  role: Role;
  url: URL;
}

/**
 * Reject cross-origin writes. In production, state-changing browser requests
 * must carry an Origin header; do not infer the trusted host from
 * attacker-supplied Host / X-Forwarded-* request headers.
 *
 * BFO_APP_ORIGIN may pin the public origin when a reverse proxy is in use.
 */
export function assertSameOrigin(req: Request): Response | null {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return null;

  if (req.headers.get('sec-fetch-site')?.toLowerCase() === 'cross-site') {
    return err('Cross-site requests are not allowed', 403);
  }

  const origin = req.headers.get('origin');
  if (!origin) {
    return process.env.NODE_ENV === 'production'
      ? err('Origin header is required for state-changing requests', 403)
      : null;
  }

  try {
    const parsedOrigin = new URL(origin);
    if (!['https:', 'http:'].includes(parsedOrigin.protocol) || parsedOrigin.origin !== origin.replace(/\/$/, '')) {
      return err('Invalid request origin', 403);
    }

    const configuredOrigin = process.env.BFO_APP_ORIGIN?.trim();
    const expectedOrigin = configuredOrigin
      ? new URL(configuredOrigin).origin
      : new URL(req.url).origin;

    if (parsedOrigin.origin !== expectedOrigin) {
      return err('Request origin does not match this application', 403);
    }
  } catch {
    return err('Invalid request origin', 403);
  }
  return null;
}

/**
 * Standard guard for org-scoped API routes:
 * 401 when logged out, 404 when org missing/foreign, 403 when action denied.
 */
export async function guard(
  req: Request,
  action?: Action,
): Promise<ReqCtx | Response> {
  // Per-IP flood protection (generous — strict limits live on auth/AI routes).
  const volRetry = ipRequestOverLimit(req, 'api', 1000, 60_000);
  if (volRetry > 0) {
    return err('Too many requests. Please slow down.', 429, { retryAfterSec: volRetry });
  }
  const originError = assertSameOrigin(req);
  if (originError) return originError;
  const auth = await getAuth();
  if (!auth) return err('Not authenticated', 401);
  const url = new URL(req.url);
  const orgId = await resolveOrgId(auth, url);
  if (!orgId) return err('No accessible workspace for this request', 404);
  const role = roleFor(auth, orgId);
  if (!role) return err('Not a member of this workspace', 403);
  if (action && !can(role, action)) return err('You do not have permission for this action', 403);

  // Platform state: suspended workspaces are read-only — GET/HEAD stay open so
  // historical records remain accessible, every write is blocked; expired
  // trials block writes (settings/auth stay open so the plan can be changed).
  const orgState = (await db
    .prepare('SELECT status, trial_ends_at FROM organizations WHERE id = ?')
    .get(orgId)) as { status?: string; trial_ends_at?: string | null } | undefined;
  const isWrite = req.method !== 'GET' && req.method !== 'HEAD';
  if (orgState?.status === 'SUSPENDED' && isWrite) {
    return err(
      'This workspace has been suspended by the platform administrator and is read-only. Contact support@gensolutions.in.',
      403,
    );
  }
  const path = url.pathname;
  const exempt = path.startsWith('/api/auth/') || path.startsWith('/api/settings') || path.startsWith('/api/onboarding');
  if (isWrite && !exempt && !isSuperadmin(auth)) {
    const trialEnds = orgState?.trial_ends_at;
    if (trialEnds && trialEnds < new Date().toISOString()) {
      return err('Your 1-month free trial has ended. Choose a plan to keep billing — your data is safe.', 402, { code: 'TRIAL_EXPIRED' });
    }
  }
  return { auth, orgId, role, url };
}

export async function readJson(req: Request): Promise<Record<string, any>> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

export function requireFields(body: Record<string, any>, fields: string[]): string | null {
  for (const f of fields) {
    const v = body[f];
    if (v === undefined || v === null || v === '') return f;
  }
  return null;
}

/** Convert a JSON body into a validated numeric field set. */
export function numField(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
