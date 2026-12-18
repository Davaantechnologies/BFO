import { guard, json, err } from '@/lib/api';
import { searchOrg } from '@/lib/search';

export const runtime = 'nodejs';

/** GET /api/search?q=… — BM25 unified search across pages, products, bills, parties. */
export async function GET(req: Request) {
  const ctx = await guard(req);
  if (ctx instanceof Response) return ctx;
  const q = (new URL(req.url).searchParams.get('q') || '').slice(0, 120);
  if (q.length === 1 && !/\d/.test(q)) return json({ results: [], query: q });
  const results = (await searchOrg(ctx.orgId, q));
  return json({ results, query: q, engine: 'bm25' });
}
