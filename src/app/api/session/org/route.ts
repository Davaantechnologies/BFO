import { getAuth, setActiveOrg } from '@/lib/auth';
import { json, err, readJson, assertSameOrigin } from '@/lib/api';

/** Switch the active workspace (professional console client switcher). */
export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;
  const auth = await getAuth();
  if (!auth) return err('Not authenticated', 401);
  const b = await readJson(req);
  const orgId = String(b.orgId || '');
  const ok = await setActiveOrg(auth, orgId);
  if (!ok) return err('You do not have access to that workspace', 403);
  return json({ ok: true, orgId });
}
