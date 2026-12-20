import { redirect } from 'next/navigation';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { db } from '@/lib/db';
import { ensureSeeded } from '@/lib/bootstrap';
import { PageHeader } from '@/components/ui';
import { OnboardingWizard } from '@/components/onboarding-wizard';

export const dynamic = 'force-dynamic';

export default async function OnboardingPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const url = new URL('/onboarding', 'http://internal');
  const orgId = await resolveOrgId(auth, url);
  const membership = auth.memberships.find((m) => m.org_id === orgId) ?? auth.primaryOrg;
  if (!membership || membership.role !== 'OWNER') redirect('/dashboard');

  const org = (await db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId)) as Record<string, unknown> | undefined;
  if (!org) redirect('/dashboard');
  if (org.onboarded_at) redirect('/dashboard');

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Welcome to BFO 👋"
        subtitle="Three quick steps to set up your business — takes about a minute."
      />
      <OnboardingWizard
        initial={{
          name: String(org.name || ''),
          phone: String(org.phone || ''),
          website: String(org.website || ''),
          logoUrl: String(org.logo_url || ''),
          invoicePrefix: String(org.invoice_prefix || 'INV-'),
          bankName: String(org.bank_name || ''),
          bankAccount: String(org.bank_account || ''),
          bankIfsc: String(org.bank_ifsc || ''),
        }}
      />
    </div>
  );
}
