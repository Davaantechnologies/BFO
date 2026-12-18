import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import { plain } from '@/lib/plain';
import { InvoiceDesigner } from '@/components/invoice-designer';

export const dynamic = 'force-dynamic';

export default async function InvoiceDesignPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/invoice-design', 'http://internal'));
  if (!orgId) redirect('/dashboard');

  const org = plain((await db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId))) as Record<string, any>;

  // Latest invoice for a realistic preview (falls back to a sample bill)
  const inv = (await db
    .prepare(
      `SELECT * FROM invoices WHERE org_id = ? AND status != 'DRAFT'
       ORDER BY issue_date DESC, rowid DESC LIMIT 1`,
    )
    .get(orgId)) as Record<string, any> | undefined;

  let invoice: Record<string, any>;
  let items: Array<Record<string, any>>;

  if (inv) {
    invoice = plain(inv) as Record<string, any>;
    items = plain(
      (await db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort').all(inv.id)),
    ) as Array<Record<string, any>>;
  } else {
    invoice = {
      number: 'IN-DEMO-0001',
      issue_date: new Date().toISOString().slice(0, 10),
      due_date: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
      customer_name: 'Acme Retail Pvt Ltd',
      customer_gstin: '29ABCDE1234F1Z5',
      pos_state_code: org.state_code,
      pos_state_name: org.state_name,
      subtotal: 2500,
      discount_total: 100,
      tax_total: 468,
      round_off: 0,
      total: 2868,
      amount_paid: 2868,
      payment_mode: 'UPI',
    };
    items = [
      {
        id: 'd1',
        description: 'Wireless Barcode Scanner',
        hsn_code: '8471',
        unit: 'PCS',
        qty: 2,
        unit_price: 1000,
        discount_pct: 5,
        gst_rate: 18,
        line_total: 2166,
      },
      {
        id: 'd2',
        description: 'Thermal Receipt Paper (80mm)',
        hsn_code: '4811',
        unit: 'BOX',
        qty: 5,
        unit_price: 100,
        discount_pct: 0,
        gst_rate: 18,
        line_total: 590,
      },
    ];
  }

  return (
    <div className="max-w-[1400px]">
      <PageHeader
        title="Invoice design"
        subtitle="Pick a bill theme, tune the accent and banners, then print — every invoice and POS receipt uses this design."
      />
      <InvoiceDesigner org={org} invoice={invoice} items={items} />
    </div>
  );
}
