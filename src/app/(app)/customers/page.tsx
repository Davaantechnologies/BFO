import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money } from '@/lib/format';
import { PageHeader, EmptyState, Badge } from '@/components/ui';
import { Users, Plus, Search, Phone, MessageCircle } from 'lucide-react';
import PartyForm from '@/components/party-form';

export const dynamic = 'force-dynamic';

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/customers', 'http://internal'));
  if (!orgId) return null;
  const sp = await searchParams;
  const q = (sp.q || '').trim();

  const rows = (
    q
      ? (await db
          .prepare(
            `SELECT c.*,
              (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE customer_id = c.id AND status IN ('SENT','PARTIAL')) AS balance,
              (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) AS invoice_count,
              (SELECT MAX(issue_date) FROM invoices WHERE customer_id = c.id) AS last_invoice
             FROM customers c WHERE c.org_id = ? AND (c.name LIKE ? OR c.gstin LIKE ? OR c.phone LIKE ?)
             ORDER BY c.name`,
          )
          .all(orgId, `%${q}%`, `%${q}%`, `%${q}%`))
      : (await db
          .prepare(
            `SELECT c.*,
              (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE customer_id = c.id AND status IN ('SENT','PARTIAL')) AS balance,
              (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) AS invoice_count,
              (SELECT MAX(issue_date) FROM invoices WHERE customer_id = c.id) AS last_invoice
             FROM customers c WHERE c.org_id = ? ORDER BY c.name`,
          )
          .all(orgId))
  ) as Array<Record<string, any>>;

  const totalBalance = rows.reduce((s, r) => s + Number(r.balance), 0);

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={`${rows.length} customers · ${money(totalBalance)} outstanding across open invoices`}
        actions={<PartyForm kind="customer" />}
      />

      <form className="mb-4 relative w-full max-w-sm no-print" action="/customers" method="GET">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input name="q" defaultValue={q} placeholder="Search name, GSTIN or phone…" className="input pl-9 py-2" />
      </form>

      {rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((c, i) => {
            const initials = c.name
              .split(/\s+/)
              .slice(0, 2)
              .map((w: string) => w[0]?.toUpperCase() || '')
              .join('');
            const avatars = [
              'bg-brand-100 text-brand-700',
              'bg-indigo-100 text-indigo-700',
              'bg-emerald-100 text-emerald-700',
              'bg-amber-100 text-amber-700',
              'bg-rose-100 text-rose-700',
            ];
            const avatar = avatars[i % avatars.length];
            const digits = String(c.phone || '').replace(/\D/g, '');
            const wa = digits.length >= 10 ? `https://wa.me/${digits.length === 10 ? '91' : ''}${digits.slice(-10)}` : null;
            const gstValid = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(c.gstin || '');
            return (
              <div key={c.id} className="card flex flex-col p-4 transition-shadow hover:shadow-pop">
                <div className="flex items-start gap-3">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black ${avatar}`}>
                    {initials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/customers/${c.id}`} className="block truncate font-semibold text-ink-900 hover:text-brand-700">
                      {c.name}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {c.gstin ? (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            gstValid ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'
                          }`}
                          title={gstValid ? 'Valid GSTIN format' : 'GSTIN format looks invalid'}
                        >
                          {gstValid ? 'GST' : 'GST ?'} {c.gstin}
                        </span>
                      ) : (
                        <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-bold text-ink-500">B2C · Unregistered</span>
                      )}
                      {Number(c.balance) > 0 ? <Badge tone="amber">Due</Badge> : <Badge tone="green">Settled</Badge>}
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-ink-50 px-2.5 py-1.5">
                    <p className="text-[9px] font-bold uppercase tracking-widest text-ink-400">Invoices</p>
                    <p className="font-bold text-ink-800">
                      {c.invoice_count}
                      <span className="ml-1 font-normal text-ink-400">
                        {c.last_invoice ? `· last ${c.last_invoice}` : '· none'}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-lg bg-ink-50 px-2.5 py-1.5 text-right">
                    <p className="text-[9px] font-bold uppercase tracking-widest text-ink-400">Balance</p>
                    <p className={`font-bold tabular-nums ${Number(c.balance) > 0 ? 'text-amber-600' : 'text-ink-500'}`}>
                      {money(c.balance)}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-1.5 border-t border-ink-100 pt-2.5">
                  {c.phone ? (
                    <a
                      href={`tel:${c.phone}`}
                      className="btn-ghost btn-sm"
                      title={`Call ${c.phone}`}
                    >
                      <Phone size={13} /> Call
                    </a>
                  ) : null}
                  {wa ? (
                    <a href={wa} target="_blank" rel="noreferrer" className="btn-ghost btn-sm text-emerald-700" title="WhatsApp">
                      <MessageCircle size={13} /> Chat
                    </a>
                  ) : null}
                  <Link href={`/pos?customer=${c.id}`} className="btn-primary btn-sm ml-auto" title="Start a POS bill for this customer">
                    <Plus size={13} /> New bill
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<Users size={40} />}
          title={q ? 'No customers found' : 'No customers yet'}
          body="Add GSTIN and state to auto-apply the right tax treatment on every invoice."
          action={<PartyForm kind="customer" />}
        />
      )}
      <p className="mt-4 text-xs text-ink-400 no-print">
        Looking to add suppliers instead?{' '}
        <Link href="/suppliers" className="font-semibold text-brand-600 hover:underline">Suppliers →</Link>
      </p>
      <div className="hidden"><Plus size={1} /></div>
    </div>
  );
}
