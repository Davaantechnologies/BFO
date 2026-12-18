import { getAuth } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { redirect } from 'next/navigation';
import ProductForm from '@/components/product-form';

export const dynamic = 'force-dynamic';

export default async function NewProductPage({
  searchParams,
}: {
  searchParams: Promise<{ barcode?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const sp = await searchParams;
  const barcode = sp.barcode ? String(sp.barcode).slice(0, 64) : undefined;
  return <ProductForm initialBarcode={barcode} />;
}
