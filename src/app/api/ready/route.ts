/**
 * GET /api/ready — readiness probe for the application and its PostgreSQL role.
 * Unlike /api/health (liveness), this endpoint performs a live database check.
 * Response details are intentionally minimal; diagnostics stay in server logs.
 */
import { assertRuntimeDatabaseRole } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    await assertRuntimeDatabaseRole();
    return Response.json({ status: 'ready', database: 'ok' });
  } catch (error) {
    console.error('[bfo] readiness check failed', error);
    return Response.json({ status: 'not_ready' }, { status: 503 });
  }
}
