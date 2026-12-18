import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate } from '@/lib/format';
import { effectiveStatus } from '@/lib/gst';
import { PageHeader, Card, StatusBadge, Badge } from '@/components/ui';
import { InvoiceActions } from '@/components/invoice-actions';
import { ReceiptDoc } from '@/components/receipt-doc';
import { ArrowLeft, ReceiptText, CheckCircle2 } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/invoices', 'http://internal'));
  if (!orgId) redirect('/dashboard');
  const { id } = await params;

  const inv = (await db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(id, orgId)) as
    | Record<string, any>
    | undefined;
  if (!inv) notFound();

  const items = (await db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort').all(id)) as Array<
    Record<string, any>
  >;
  const payments = (await db
    .prepare('SELECT * FROM payments WHERE invoice_id = ? ORDER BY paid_date, rowid')
    .all(id)) as Array<Record<string, any>>;
  const org = (await db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId)) as Record<string, any>;
  const st = effectiveStatus(inv as never);
  const outstanding = Math.max(0, Number(inv.total) - Number(inv.amount_paid));

  return (
    <div className="max-w-4xl">
      <div className="no-print">
        <PageHeader
          title={
            <span className="flex items-center gap-3">
              <Link href="/invoices" className="btn-ghost btn-sm -ml-2" aria-label="Back">
                <ArrowLeft size={15} />
              </Link>
              {inv.number}
              <StatusBadge status={st} />
            </span>
          }
          subtitle={`${inv.customer_name} · issued ${fmtDate(inv.issue_date)} · due ${fmtDate(inv.due_date)}`}
          actions={
            <InvoiceActions invoiceId={inv.id} status={st} outstanding={outstanding} />
          }
        />
      </div>

      {/* Tax invoice (printable — themed by Invoice Design) */}
      <Card className="print-area overflow-hidden p-0">
        <ReceiptDoc invoice={inv} items={items} org={org} variant="invoice" />
      </Card>

      {/* Payments & notes (screen only) */}
      <div className="mt-4 no-print">
        <Card>
          {payments.length ? (
            <div>
              <p className="label mb-2">Payments received</p>
              <ul className="space-y-1.5">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between rounded-lg border border-ink-200 px-3 py-2 text-xs">
                    <span className="flex items-center gap-1.5 text-emerald-600">
                      <CheckCircle2 size={13} /> {money(p.amount)}
                    </span>
                    <span className="text-ink-500">{p.mode}{p.ref_no ? ` · ${p.ref_no}` : ''}</span>
                    <span className="font-medium text-ink-700">{fmtDate(p.paid_date)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-ink-500">No payments recorded yet.</p>
          )}
          {inv.notes ? (
            <p className="mt-4 rounded-lg border border-dashed border-ink-200 p-3 text-xs italic text-ink-500">
              “{inv.notes}”
            </p>
          ) : null}
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 no-print">
        <Badge tone={st === 'PAID' ? 'green' : st === 'OVERDUE' ? 'red' : 'indigo'}>
          {st}
        </Badge>
        {inv.status === 'DRAFT' ? (
          <span className="text-xs text-ink-500">
            Draft — send it to post to the books and reduce stock.
          </span>
        ) : (
          <span className="text-xs text-ink-500">
            Posted to accounting journal · <ReceiptText size={11} className="inline" /> stock adjusted
          </span>
        )}
      </div>
    </div>
  );
}
