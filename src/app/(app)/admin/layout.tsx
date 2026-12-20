import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/auth';
import { platformRole } from '@/lib/admin';
import { ensureSeeded } from '@/lib/bootstrap';
import { AdminTabs } from '@/components/admin-tabs';

/** Platform area — internal team only (ADMIN / SUPPORT / BILLING); everyone else bounces. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  if (!platformRole(auth)) redirect('/dashboard');
  return (
    <>
      <AdminTabs />
      {children}
    </>
  );
}
