/**
 * GET /api/health — liveness probe for deploys and uptime checks.
 * No authentication, no database access, no configuration or version details.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return Response.json({
    status: 'ok',
    uptimeSec: Math.round(process.uptime()),
    ts: new Date().toISOString(),
  });
}
