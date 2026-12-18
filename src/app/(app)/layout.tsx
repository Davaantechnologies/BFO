import { redirect } from 'next/navigation';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { AppShell } from '@/components/shell';
import { db } from '@/lib/db';
import { ToastProvider } from '@/components/toast';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const url = new URL('/', 'http://internal');
  const orgId = await resolveOrgId(auth, url);
  const activeOrg = auth.memberships.find((m) => m.org_id === orgId) ?? auth.primaryOrg;
  const orgRow = orgId
    ? (db.prepare('SELECT logo_url FROM organizations WHERE id = ?').get(orgId) as { logo_url?: string | null } | undefined)
    : undefined;

  return (
    <ToastProvider>
      <AppShell user={auth.user} memberships={auth.memberships} activeOrg={activeOrg} logoUrl={orgRow?.logo_url || null}>
        {children}
      </AppShell>
    </ToastProvider>
  );
}
