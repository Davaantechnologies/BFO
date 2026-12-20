import { redirect } from 'next/navigation';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { platformRole } from '@/lib/admin';
import { ensureSeeded } from '@/lib/bootstrap';
import { AppShell } from '@/components/shell';
import { db } from '@/lib/db';
import { ToastProvider } from '@/components/toast';
import { OnboardingGate } from '@/components/onboarding-gate';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const url = new URL('/', 'http://internal');
  const orgId = await resolveOrgId(auth, url);
  const activeOrg = auth.memberships.find((m) => m.org_id === orgId) ?? auth.primaryOrg;
  const orgRow = orgId
    ? ((await db.prepare('SELECT logo_url, trial_ends_at, onboarded_at, status FROM organizations WHERE id = ?').get(orgId)) as
        | { logo_url?: string | null; trial_ends_at?: string | null; onboarded_at?: string | null; status?: string }
        | undefined)
    : undefined;

  return (
    <ToastProvider>
      <AppShell
        user={auth.user}
        memberships={auth.memberships}
        activeOrg={activeOrg}
        logoUrl={orgRow?.logo_url || null}
        hasPlatformAccess={platformRole(auth) !== null}
        trialEndsAt={orgRow?.trial_ends_at ?? null}
        orgStatus={orgRow?.status ?? null}
      >
        <OnboardingGate done={!!orgRow?.onboarded_at} isOwner={activeOrg?.role === 'OWNER'}>
          {children}
        </OnboardingGate>
      </AppShell>
    </ToastProvider>
  );
}
