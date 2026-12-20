import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { redirect } from 'next/navigation';
import { PageHeader, Badge } from '@/components/ui';
import { ScannerSetup } from '@/components/scanner-setup';
import { Usb } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function DevicesPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/settings/devices', 'http://internal'));
  if (!orgId) redirect('/dashboard');

  const samples = plain(
    (await db
      .prepare(
        `SELECT p.id, p.name, p.sku, p.barcode,
           COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
         FROM products p WHERE p.org_id = ? AND p.barcode IS NOT NULL
         ORDER BY p.name LIMIT 3`,
      )
      .all(orgId)),
  ) as Array<{ id: string; name: string; sku: string; barcode: string | null; stock: number }>;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Devices & scanners"
        subtitle="Set up a USB or Bluetooth scanning gun, run the input test, and print BFO test labels. Camera scanning is available on POS Billing."
        actions={
          <Badge tone="indigo">
            <Usb size={11} /> BFO Smart Scanning
          </Badge>
        }
      />
      <ScannerSetup samples={samples} />
    </div>
  );
}
