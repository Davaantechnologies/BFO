/**
 * Double-entry accounting engine.
 * Every business event posts a balanced journal entry; reports read only
 * from journal_lines, so the books always reconcile.
 */
import { db, tx } from './db';
import { newId } from './crypto';
import { round2, todayISO } from './format';

export interface AccountRow {
  id: string;
  org_id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  subtype: string;
  is_system: number;
  is_active: number;
}

/** Standard chart of accounts provisioned for every organisation. */
export const SYSTEM_ACCOUNTS: Array<Omit<AccountRow, 'id' | 'org_id'>> = [
  { code: '1000', name: 'Cash in Hand', type: 'ASSET', subtype: 'CASH', is_system: 1, is_active: 1 },
  { code: '1010', name: 'Bank Account', type: 'ASSET', subtype: 'BANK', is_system: 1, is_active: 1 },
  { code: '1100', name: 'Accounts Receivable', type: 'ASSET', subtype: 'RECEIVABLE', is_system: 1, is_active: 1 },
  { code: '1200', name: 'Inventory', type: 'ASSET', subtype: 'INVENTORY', is_system: 1, is_active: 1 },
  { code: '1300', name: 'GST Input Tax Credit', type: 'ASSET', subtype: 'TAX', is_system: 1, is_active: 1 },
  { code: '2000', name: 'Accounts Payable', type: 'LIABILITY', subtype: 'PAYABLE', is_system: 1, is_active: 1 },
  { code: '2100', name: 'GST Payable (Output Tax)', type: 'LIABILITY', subtype: 'TAX', is_system: 1, is_active: 1 },
  { code: '3000', name: "Owner's Capital", type: 'EQUITY', subtype: 'CAPITAL', is_system: 1, is_active: 1 },
  { code: '3100', name: 'Retained Earnings', type: 'EQUITY', subtype: 'RETAINED', is_system: 1, is_active: 1 },
  { code: '4000', name: 'Sales Revenue', type: 'INCOME', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '4100', name: 'Other Income', type: 'INCOME', subtype: 'OTHER', is_system: 1, is_active: 1 },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE', subtype: 'COGS', is_system: 1, is_active: 1 },
  { code: '5100', name: 'Rent & Utilities', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5200', name: 'Salaries & Wages', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5300', name: 'Marketing & Selling', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5400', name: 'Professional Fees', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5500', name: 'Bank Charges & Fees', type: 'EXPENSE', subtype: 'FINANCE', is_system: 1, is_active: 1 },
  { code: '5900', name: 'Miscellaneous Expense', type: 'EXPENSE', subtype: 'OTHER', is_system: 1, is_active: 1 },
];

export async function ensureAccounts(orgId: string): Promise<void>{
  const count = ((await db.prepare('SELECT COUNT(*) c FROM accounts WHERE org_id = ?').get(orgId)) as { c: number }).c;
  if (count > 0) return;
  const ins = db.prepare(
    `INSERT INTO accounts (id, org_id, code, name, type, subtype, is_system, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const a of SYSTEM_ACCOUNTS) {
    (await ins.run(newId('acc'), orgId, a.code, a.name, a.type, a.subtype, a.is_system, a.is_active));
  }
}

export async function accountByCode(orgId: string, code: string): Promise<AccountRow>{
  const row = (await db
    .prepare('SELECT * FROM accounts WHERE org_id = ? AND code = ?')
    .get(orgId, code)) as AccountRow | undefined;
  if (!row) throw new Error(`Account ${code} not found for org ${orgId}`);
  return row;
}

export async function nextDocNumber(orgId: string, kind: 'INVOICE' | 'PURCHASE' | 'JOURNAL'): Promise<string>{
  // Never collide with documents that already exist (e.g. seeded sequences).
  const table = kind === 'INVOICE' ? 'invoices' : kind === 'PURCHASE' ? 'purchases' : 'journal_entries';
  let floor = 0;
  try {
    floor = ((await db.prepare(`SELECT COUNT(*) c FROM ${table} WHERE org_id = ?`).get(orgId)) as { c: number }).c;
  } catch {
    floor = 0;
  }
  // Atomic take-number: upsert + RETURNING under the primary-key row lock, so
  // two concurrent callers can never receive the same value (the old
  // read-then-update let both read the same counter and duplicate an invoice
  // number). Semantics unchanged: next = max(prev + 1, floor + 1).
  const row = (await db
    .prepare(
      `INSERT INTO counters (org_id, kind, value) VALUES (?, ?, ?)
       ON CONFLICT (org_id, kind) DO UPDATE SET value = GREATEST(counters.value + 1, excluded.value)
       RETURNING value`,
    )
    .get(orgId, kind, floor + 1)) as { value: number };
  const next = row.value;
  if (kind === 'INVOICE') {
    const org = (await db.prepare('SELECT invoice_prefix FROM organizations WHERE id = ?').get(orgId)) as
      | { invoice_prefix: string }
      | undefined;
    const fy = fySuffix(new Date());
    return `${org?.invoice_prefix || 'INV'}-${fy}-${String(next).padStart(4, '0')}`;
  }
  if (kind === 'PURCHASE') {
    const fy = fySuffix(new Date());
    return `PUR-${fy}-${String(next).padStart(4, '0')}`;
  }
  return `JE-${fySuffix(new Date())}-${String(next).padStart(4, '0')}`;
}

function fySuffix(d: Date): string {
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}-${String((start + 1) % 100).padStart(2, '0')}`;
}

interface JLine {
  accountId: string;
  debit?: number;
  credit?: number;
  partyType?: string | null;
  partyId?: string | null;
}

interface PostInput {
  orgId: string;
  date: string;
  memo: string;
  refType?: string;
  refId?: string;
  postedBy?: string | null;
  lines: JLine[];
}

/** Post a balanced journal entry. Throws if debits != credits. */
export async function postJournal(input: PostInput): Promise<string>{
  if (!input.orgId || !input.date || !input.memo.trim()) {
    throw new Error('Journal organisation, date and memo are required');
  }
  if (input.lines.length < 2) throw new Error('Journal needs at least two lines');

  for (const line of input.lines) {
    const debit = Number(line.debit ?? 0);
    const credit = Number(line.credit ?? 0);
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
      throw new Error('Journal amounts must be finite, non-negative numbers');
    }
    if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      throw new Error('Each journal line must contain either a debit or a credit, not both');
    }
    const account = (await db
      .prepare('SELECT id FROM accounts WHERE id = ? AND org_id = ? AND is_active = 1')
      .get(line.accountId, input.orgId));
    if (!account) throw new Error('Journal account is missing, inactive or belongs to another organisation');
  }

  const totalD = round2(input.lines.reduce((s, l) => s + (l.debit || 0), 0));
  const totalC = round2(input.lines.reduce((s, l) => s + (l.credit || 0), 0));
  if (totalD <= 0 || totalC <= 0 || Math.abs(totalD - totalC) > 0.01) {
    throw new Error(`Journal not balanced: Dr ${totalD} vs Cr ${totalC}`);
  }

  // Atomic posting: entry + every line commit together in one transaction
  // (a deferred balance trigger rejects any partial entry), and source-backed
  // entries stay idempotent under concurrency through the unique
  // (org_id, ref_type, ref_id) index instead of a read-then-insert check.
  return await tx(async () => {
    if (input.refType && input.refId) {
      const existing = (await db
        .prepare('SELECT id FROM journal_entries WHERE org_id = ? AND ref_type = ? AND ref_id = ? LIMIT 1')
        .get(input.orgId, input.refType, input.refId)) as { id: string } | undefined;
      if (existing) return existing.id;
    }

    const entryId = newId('je');
    if (input.refType && input.refId) {
      const inserted = (await db
        .prepare(
          `INSERT INTO journal_entries (id, org_id, entry_date, memo, ref_type, ref_id, posted_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (org_id, ref_type, ref_id) WHERE ref_type IS NOT NULL AND ref_id IS NOT NULL
           DO NOTHING RETURNING id`,
        )
        .get(entryId, input.orgId, input.date, input.memo, input.refType, input.refId, input.postedBy ?? null)) as
        | { id: string }
        | undefined;
      if (!inserted) {
        // A concurrent retry won the race; its entry (with lines) is committed.
        const winner = (await db
          .prepare('SELECT id FROM journal_entries WHERE org_id = ? AND ref_type = ? AND ref_id = ? LIMIT 1')
          .get(input.orgId, input.refType, input.refId)) as { id: string } | undefined;
        if (!winner) throw new Error('Journal idempotency conflict — please retry');
        return winner.id;
      }
    } else {
      (await db.prepare(
        `INSERT INTO journal_entries (id, org_id, entry_date, memo, ref_type, ref_id, posted_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(entryId, input.orgId, input.date, input.memo, input.refType ?? null, input.refId ?? null, input.postedBy ?? null));
    }
    const ins = db.prepare(
      `INSERT INTO journal_lines (id, entry_id, account_id, debit, credit, party_type, party_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const l of input.lines) {
      (await ins.run(
        newId('jl'),
        entryId,
        l.accountId,
        round2(l.debit || 0),
        round2(l.credit || 0),
        l.partyType ?? null,
        l.partyId ?? null,
      ));
    }
    return entryId;
  });
}

export async function reverseJournal(orgId: string, refType: string, refId: string, date: string, memo: string): Promise<void>{
  const entries = (await db
    .prepare('SELECT id FROM journal_entries WHERE org_id = ? AND ref_type = ? AND ref_id = ?')
    .all(orgId, refType, refId)) as Array<{ id: string }>;
  for (const e of entries) {
    const lines = (await db.prepare('SELECT * FROM journal_lines WHERE entry_id = ?').all(e.id)) as Array<{
      account_id: string;
      debit: number;
      credit: number;
    }>;
    (await postJournal({
      orgId,
      date,
      memo,
      refType: 'REVERSAL',
      refId: e.id,
      lines: lines.map((l) => ({
        accountId: l.account_id,
        debit: l.credit,
        credit: l.debit,
      })),
    }));
  }
}

// ---------- Business event postings ----------

export interface InvoicePostingItem {
  product_id: string | null;
  qty: number;
  line_net: number;
  tax_amount: number;
}

/** Recognise revenue, output GST, receivables and weighted-average COGS. */
export async function postInvoice(inv: {
  id: string;
  org_id: string;
  issue_date: string;
  number: string;
  customer_id: string | null;
  subtotal: number;
  tax_total: number;
  total: number;
  created_by?: string | null;
}, items: InvoicePostingItem[]): Promise<string>{
  (await ensureAccounts(inv.org_id));
  const ar = (await accountByCode(inv.org_id, '1100'));
  const sales = (await accountByCode(inv.org_id, '4000'));
  const gst = (await accountByCode(inv.org_id, '2100'));
  const cogsAccount = (await accountByCode(inv.org_id, '5000'));
  const inventoryAccount = (await accountByCode(inv.org_id, '1200'));

  // Sales credit absorbs invoice-level round-off so the receivable journal balances.
  const salesCredit = round2(inv.total - inv.tax_total);
  const lines: JLine[] = [
    { accountId: ar.id, debit: inv.total, partyType: 'CUSTOMER', partyId: inv.customer_id },
    { accountId: sales.id, credit: salesCredit },
  ];
  if (inv.tax_total > 0) lines.push({ accountId: gst.id, credit: inv.tax_total });

  // Product purchase_price is maintained as a moving weighted-average cost.
  // Non-catalogue service/fee lines do not create inventory or COGS.
  let totalCogs = 0;
  for (const item of items) {
    if (!item.product_id) continue;
    const qty = Number(item.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Inventory invoice lines must have a positive quantity');
    }
    const product = (await db
      .prepare('SELECT purchase_price FROM products WHERE id = ? AND org_id = ?')
      .get(item.product_id, inv.org_id)) as { purchase_price: number } | undefined;
    if (!product) throw new Error('Invoice product is missing or belongs to another organisation');
    const unitCost = Number(product.purchase_price);
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      throw new Error(`Invalid moving-average cost for product ${item.product_id}`);
    }
    totalCogs = round2(totalCogs + round2(unitCost * qty));
  }

  if (totalCogs > 0) {
    lines.push({ accountId: cogsAccount.id, debit: totalCogs });
    lines.push({ accountId: inventoryAccount.id, credit: totalCogs });
  }

  return (await postJournal({
    orgId: inv.org_id,
    date: inv.issue_date,
    memo: `Sales invoice ${inv.number}`,
    refType: 'INVOICE',
    refId: inv.id,
    postedBy: inv.created_by ?? null,
    lines,
  }));
}

export async function postPayment(p: {
  id: string;
  org_id: string;
  direction: 'IN' | 'OUT';
  party_type: string;
  party_id: string | null;
  party_name: string;
  invoice_id?: string | null;
  amount: number;
  mode: string;
  ref_no?: string | null;
  paid_date: string;
  created_by?: string | null;
}): Promise<string> {
  (await ensureAccounts(p.org_id));
  const bank = (await accountByCode(p.org_id, p.mode === 'CASH' ? '1000' : '1010'));
  const ar = (await accountByCode(p.org_id, '1100'));
  const ap = (await accountByCode(p.org_id, '2000'));
  const lines: JLine[] =
    p.direction === 'IN'
      ? [
          { accountId: bank.id, debit: p.amount },
          {
            accountId: ar.id,
            credit: p.amount,
            partyType: p.party_type,
            partyId: p.party_id,
          },
        ]
      : [
          {
            accountId: ap.id,
            debit: p.amount,
            partyType: p.party_type,
            partyId: p.party_id,
          },
          { accountId: bank.id, credit: p.amount },
        ];
  return (await postJournal({
    orgId: p.org_id,
    date: p.paid_date,
    memo:
      p.direction === 'IN'
        ? `Payment received${p.party_name ? ` from ${p.party_name}` : ''}${p.ref_no ? ` (${p.ref_no})` : ''}`
        : `Payment made${p.party_name ? ` to ${p.party_name}` : ''}${p.ref_no ? ` (${p.ref_no})` : ''}`,
    refType: 'PAYMENT',
    refId: p.id,
    postedBy: p.created_by ?? null,
    lines,
  }));
}

export async function postPurchase(p: {
  id: string;
  org_id: string;
  invoice_date: string;
  number: string;
  supplier_id: string | null;
  supplier_name: string;
  subtotal: number;
  tax_total: number;
  total: number;
  created_by?: string | null;
}, items: Array<{ product_id: string | null; line_net: number; tax_amount: number }>): Promise<string>{
  (await ensureAccounts(p.org_id));
  const inventory = (await accountByCode(p.org_id, '1200'));
  const itc = (await accountByCode(p.org_id, '1300'));
  const expense = (await accountByCode(p.org_id, '5900'));
  const ap = (await accountByCode(p.org_id, '2000'));

  // Catalogue-linked goods are inventory. Unlinked lines are treated as
  // miscellaneous operating expense until the user classifies them otherwise.
  const lines: JLine[] = [];
  let allocatedBase = 0;
  let largestBaseLineIndex = -1;
  for (const item of items) {
    const amount = round2(Number(item.line_net));
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error('Purchase line amounts must be finite and non-negative');
    }
    if (amount === 0) continue;

    const target = item.product_id ? inventory : expense;
    if (item.product_id) {
      const product = (await db
        .prepare('SELECT id FROM products WHERE id = ? AND org_id = ?')
        .get(item.product_id, p.org_id));
      if (!product) throw new Error('Purchase product is missing or belongs to another organisation');
    }
    lines.push({ accountId: target.id, debit: amount });
    if (largestBaseLineIndex < 0 || amount > Number(lines[largestBaseLineIndex].debit || 0)) {
      largestBaseLineIndex = lines.length - 1;
    }
    allocatedBase = round2(allocatedBase + amount);
  }

  // Keep invoice-level rounding on the largest base line so a paise adjustment
  // cannot create a negative debit on a small mixed inventory/expense line.
  const baseTotal = round2(p.total - p.tax_total);
  const rounding = round2(baseTotal - allocatedBase);
  if (Math.abs(rounding) >= 0.01) {
    if (largestBaseLineIndex < 0) {
      lines.push({ accountId: expense.id, debit: baseTotal });
    } else {
      const currentDebit = Number(lines[largestBaseLineIndex].debit || 0);
      const adjustedDebit = round2(currentDebit + rounding);
      if (adjustedDebit < 0) throw new Error('Purchase rounding adjustment would make a base line negative');
      lines[largestBaseLineIndex].debit = adjustedDebit;
    }
  }
  if (p.tax_total > 0) lines.push({ accountId: itc.id, debit: p.tax_total });
  lines.push({
    accountId: ap.id,
    credit: p.total,
    partyType: 'SUPPLIER',
    partyId: p.supplier_id,
  });

  return (await postJournal({
    orgId: p.org_id,
    date: p.invoice_date,
    memo: `Purchase ${p.number} — ${p.supplier_name}`,
    refType: 'PURCHASE',
    refId: p.id,
    postedBy: p.created_by ?? null,
    lines,
  }));
}

/** Stock movement bookkeeping shared by purchases, sales and adjustments. */
export async function moveStock(input: {
  orgId: string;
  productId: string;
  warehouseId: string | null;
  delta: number;
  reason: string;
  refType?: string;
  refId?: string;
  note?: string;
  createdBy?: string | null;
  /** false = reject a result below zero (used by manual stock adjustments). */
  allowNegative?: boolean;
}): Promise<void>{
  // Atomic: level lookup, relative update and the move row commit together, so
  // concurrent movements cannot lose an update (the old read-then-write
  // sequence raced). Nested calls simply join the caller's transaction.
  await tx(async () => {
    let wh = input.warehouseId;
    if (wh) {
      // Tenancy: a warehouse id from another workspace must never be usable.
      const owned = (await db
        .prepare('SELECT id FROM warehouses WHERE id = ? AND org_id = ?')
        .get(wh, input.orgId)) as { id: string } | undefined;
      if (!owned) throw new Error('Warehouse not found in this workspace');
    } else {
      const def = (await db
        .prepare('SELECT id FROM warehouses WHERE org_id = ? ORDER BY is_default DESC LIMIT 1')
        .get(input.orgId)) as { id: string } | undefined;
      if (!def) return; // no warehouse configured → stock is not tracked here
      wh = def.id;
    }

    const level = (await db
      .prepare('SELECT id, qty FROM inventory_levels WHERE product_id = ? AND warehouse_id = ? AND org_id = ?')
      .get(input.productId, wh, input.orgId)) as { id: string; qty: number } | undefined;
    if (level) {
      // Relative increment under the row lock — no read-then-write window.
      const updated = (await db
        .prepare('UPDATE inventory_levels SET qty = qty + ? WHERE id = ? AND org_id = ? RETURNING qty')
        .get(input.delta, level.id, input.orgId)) as { qty: number } | undefined;
      if (input.allowNegative === false && updated && updated.qty < 0) {
        throw new Error(`Adjustment would make stock negative (${level.qty} + ${input.delta})`);
      }
    } else {
      if (input.allowNegative === false && input.delta < 0) {
        throw new Error(`Adjustment would make stock negative (${input.delta})`);
      }
      try {
        (await db.prepare(
          `INSERT INTO inventory_levels (id, org_id, product_id, warehouse_id, qty)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(newId('inv'), input.orgId, input.productId, wh, input.delta));
      } catch (e) {
        // Concurrent insert of the same (product, warehouse) row: retry as a
        // relative update. A negative result is impossible here: the row did
        // not exist before and delta >= 0 was checked above.
        if ((e as { code?: string }).code !== '23505') throw e;
        (await db
          .prepare(
            'UPDATE inventory_levels SET qty = qty + ? WHERE product_id = ? AND warehouse_id = ? AND org_id = ?',
          )
          .run(input.delta, input.productId, wh, input.orgId));
      }
    }
    (await db.prepare(
      `INSERT INTO stock_moves (id, org_id, product_id, warehouse_id, delta, reason, ref_type, ref_id, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId('sm'),
      input.orgId,
      input.productId,
      wh,
      input.delta,
      input.reason,
      input.refType ?? null,
      input.refId ?? null,
      input.note ?? null,
      input.createdBy ?? null,
    ));
  });
}

/** Helper used by API routes: run several posting steps atomically. */
export async function postAll(fn: () => void): Promise<void>{
  await tx(fn);
}
