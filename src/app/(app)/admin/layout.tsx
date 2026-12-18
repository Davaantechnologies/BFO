import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/auth';
import { isSuperadmin } from '@/lib/admin';
import { ensureSeeded } from '@/lib/bootstrap';

/** Platform admin area — superadmins only; everyone else bounces to the dashboard. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  if (!isSuperadmin(auth)) redirect('/dashboard');
  return <>{children}</>;
}
