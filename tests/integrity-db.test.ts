/**
 * Core Integrity V1.1 — DB-backed concurrency, rollback and accounting
 * regression tests. Requires DATABASE_URL (owner/migration credentials).
 * Run: npm run test:integrity  (CI runs this after db:migrate).
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { nextDocNumber, postJournal, moveStock } from '../src/lib/accounting';
import { auditStockTenancy, repairFixable } from '../src/lib/stock-tenancy';
import { closePool } from '../src/lib/db';

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required for integrity tests');
}
const pool = new Pool({ connectionString: url, max: 8 });

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const orgA = `it_org_a_${suffix}`;
const orgB = `it_org_b_${suffix}`;
const whA = `it_wh_a_${suffix}`;
const whB = `it_wh_b_${suffix}`;
const prodA = `it_prod_a_${suffix}`;
const prodB = `it_prod_b_${suffix}`;
const accA = `it_acc_a_${suffix}`;
const accB = `it_acc_b_${suffix}`;

before(async () => {
  await pool.query(
    `INSERT INTO organizations (id, name, state_code, state_name) VALUES ($1, $2, '27', 'Maharashtra'), ($3, $4, '27', 'Maharashtra')`,
    [orgA, `ItOrgA ${suffix}`, orgB, `ItOrgB ${suffix}`],
  );
  await pool.query(
    `INSERT INTO warehouses (id, org_id, name, is_default) VALUES ($1, $2, 'WH A', 1), ($3, $4, 'WH B', 1)`,
    [whA, orgA, whB, orgB],
  );
  await pool.query(
    `INSERT INTO products (id, org_id, sku, name) VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)`,
    [prodA, orgA, `IT-${suffix}`, 'Integrity Product', prodB, orgB, `ITB-${suffix}`, 'Integrity Product B'],
  );
  await pool.query(
    `INSERT INTO accounts (id, org_id, code, name, type) VALUES
      ($1, $2, '5000', 'IT Expense', 'EXPENSE'),
      ($3, $2, '1000', 'IT Cash', 'ASSET')`,
    [accA, orgA, accB],
  );
});

after(async () => {
  // Explicit cleanup (owner credentials bypass RLS); org delete cascades the rest.
  await pool.query(`DELETE FROM stock_moves WHERE org_id IN ($1, $2)`, [orgA, orgB]).catch(() => undefined);
  await pool.query(`DELETE FROM inventory_levels WHERE org_id IN ($1, $2)`, [orgA, orgB]).catch(() => undefined);
  await pool.query(
    `DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE org_id IN ($1, $2))`,
    [orgA, orgB],
  ).catch(() => undefined);
  await pool.query(`DELETE FROM journal_entries WHERE org_id IN ($1, $2)`, [orgA, orgB]).catch(() => undefined);
  await pool.query(`DELETE FROM organizations WHERE id IN ($1, $2)`, [orgA, orgB]).catch(() => undefined);
  await pool.end();
  await closePool();
});

const levelQty = async (): Promise<number> => {
  const r = await pool.query(`SELECT qty FROM inventory_levels WHERE product_id = $1 AND warehouse_id = $2`, [prodA, whA]);
  return r.rows.length ? Number(r.rows[0].qty) : NaN;
};

test('concurrent nextDocNumber never issues the same number twice', async () => {
  const nums = await Promise.all(Array.from({ length: 12 }, () => nextDocNumber(orgA, 'INVOICE')));
  assert.equal(new Set(nums).size, 12, `duplicates in ${nums.join(',')}`);
});

test('concurrent moveStock upserts lose no updates (single-statement ON CONFLICT)', async () => {
  await Promise.all([
    moveStock({ orgId: orgA, productId: prodA, warehouseId: whA, delta: 5, reason: 'ADJUSTMENT', note: 'it+5' }),
    moveStock({ orgId: orgA, productId: prodA, warehouseId: whA, delta: 7, reason: 'ADJUSTMENT', note: 'it+7' }),
  ]);
  assert.equal(await levelQty(), 12);
});

test('negative-guard failure rolls back the level AND the stock_moves row', async () => {
  const before = await levelQty();
  await assert.rejects(
    () => moveStock({ orgId: orgA, productId: prodA, warehouseId: whA, delta: -100, reason: 'ADJUSTMENT', allowNegative: false }),
    /negative/,
  );
  assert.equal(await levelQty(), before, 'level qty must be unchanged after rollback');
  const moves = await pool.query(`SELECT count(*)::int AS c FROM stock_moves WHERE product_id = $1 AND delta = -100`, [prodA]);
  assert.equal(moves.rows[0].c, 0, 'failed adjustment must not leave a stock_moves row');
});

test('concurrent postJournal with the same ref posts exactly one entry', async () => {
  const refId = `it_ref_${suffix}`;
  const input = {
    orgId: orgA,
    date: '2026-12-22',
    memo: `Integrity idempotency ${suffix}`,
    refType: 'INVOICE',
    refId,
    lines: [
      { accountId: accA, debit: 10, credit: 0 },
      { accountId: accB, debit: 0, credit: 10 },
    ],
  };
  const [a, b] = await Promise.all([postJournal(input), postJournal(input)]);
  assert.equal(a, b, 'both callers must get the same entry id');
  const rows = await pool.query(`SELECT id FROM journal_entries WHERE org_id = $1 AND ref_type = 'INVOICE' AND ref_id = $2`, [orgA, refId]);
  assert.equal(rows.rows.length, 1, 'exactly one entry per source ref');
  const lines = await pool.query(`SELECT count(*)::int AS c FROM journal_lines WHERE entry_id = $1`, [a]);
  assert.equal(lines.rows[0].c, 2, 'entry must carry its lines exactly once');
});

test('journal header with zero lines is rejected at commit', async () => {
  const client = await pool.connect();
  const jeId = `it_je_empty_${suffix}`;
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO journal_entries (id, org_id, entry_date, memo) VALUES ($1, $2, '2026-12-22', 'empty')`, [jeId, orgA]);
    await client.query('COMMIT');
    assert.fail('header-only journal entry committed');
  } catch (e: any) {
    // Roll back FIRST so an assertion failure can never leak an aborted
    // client back into the pool.
    await client.query('ROLLBACK').catch(() => undefined);
    assert.match(String(e.message), /at least two lines/);
  } finally {
    client.release();
  }
});

test('a ₹0.01 imbalance is rejected by the DB trigger (exact paisa rule)', async () => {
  const client = await pool.connect();
  const jeId = `it_je_off_${suffix}`;
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO journal_entries (id, org_id, entry_date, memo) VALUES ($1, $2, '2026-12-22', 'off by a paise')`, [jeId, orgA]);
    await client.query(`INSERT INTO journal_lines (id, entry_id, account_id, debit, credit) VALUES ('it_l1_${suffix}', $1, $2, 100, 0)`, [jeId, accA]);
    await client.query(`INSERT INTO journal_lines (id, entry_id, account_id, debit, credit) VALUES ('it_l2_${suffix}', $1, $2, 0, 99.99)`, [jeId, accB]);
    await client.query('COMMIT');
    assert.fail('unbalanced entry committed');
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    assert.match(String(e.message), /does not balance/);
  } finally {
    client.release();
  }
});

test('postJournal rejects a ₹0.01 imbalance up front — same rule as the DB (no row created)', async () => {
  const memo = `Integrity paise off ${suffix}`;
  await assert.rejects(
    () =>
      postJournal({
        orgId: orgA,
        date: '2026-12-22',
        memo,
        lines: [
          { accountId: accA, debit: 100, credit: 0 },
          { accountId: accB, debit: 0, credit: 99.99 },
        ],
      }),
    /paise|not balanced/,
  );
  const rows = await pool.query(`SELECT id FROM journal_entries WHERE org_id = $1 AND memo = $2`, [orgA, memo]);
  assert.equal(rows.rows.length, 0, 'rejected posting must not create a header');
});

test('cross-tenant inventory_levels insert is blocked by the composite FK', async () => {
  await assert.rejects(
    () =>
      pool.query(`INSERT INTO inventory_levels (id, org_id, product_id, warehouse_id, qty) VALUES ($1, $2, $3, $4, 1)`, [
        `it_il_bad_${suffix}`,
        orgA, // row claims org A …
        prodA,
        whB, // … but the warehouse belongs to org B
      ]),
    (e: any) => e.code === '23503',
  );
});

test('audit detects legacy cross-tenant rows; repair realigns fixable ones only', async () => {
  // Create legacy-style bad rows with RI disabled (only possible as superuser,
  // exactly like data written before the NOT VALID FKs existed).
  const client = await pool.connect();
  try {
    // Same connection for the mode switch and the inserts — replica mode
    // disables RI checks so legacy-style cross-tenant rows can be created.
    await client.query('SET session_replication_role = replica');
    // Fixable: row claims org A, but product+warehouse both belong to org B.
    // Uses its own (product, warehouse) pair — that key is unique.
    await client.query(`INSERT INTO inventory_levels (id, org_id, product_id, warehouse_id, qty) VALUES ($1, $2, $3, $4, 3)`, [
      `it_il_fix_${suffix}`, orgA, prodB, whB,
    ]);
    // Conflicting: product belongs to org A, warehouse to org B — no safe repair.
    await client.query(`INSERT INTO stock_moves (id, org_id, product_id, warehouse_id, delta, reason) VALUES ($1, $2, $3, $4, 1, 'ADJUSTMENT')`, [
      `it_sm_conf_${suffix}`, orgA, prodA, whB,
    ]);
    await client.query('SET session_replication_role = origin');
  } finally {
    client.release();
  }

  const dirty = await auditStockTenancy();
  assert.ok(dirty.fixableLevels.some((o) => o.id === `it_il_fix_${suffix}`), 'fixable level must be detected');
  assert.ok(dirty.conflicting.some((o) => o.id === `it_sm_conf_${suffix}`), 'conflicting move must be detected');
  assert.equal(dirty.clean, false);

  const fixed = await repairFixable();
  assert.ok(fixed.levels >= 1, 'repair must realign the fixable row');

  const afterRepair = await auditStockTenancy();
  assert.ok(!afterRepair.fixableLevels.some((o) => o.id === `it_il_fix_${suffix}`), 'fixable row must be gone after repair');
  assert.ok(afterRepair.conflicting.some((o) => o.id === `it_sm_conf_${suffix}`), 'conflicting row must never be auto-repaired or deleted');

  // Manual cleanup of the deliberately-conflicting row, then audit must be clean.
  await pool.query(`DELETE FROM stock_moves WHERE id = $1`, [`it_sm_conf_${suffix}`]);
  await pool.query(`DELETE FROM inventory_levels WHERE id = $1`, [`it_il_fix_${suffix}`]);
  const clean = await auditStockTenancy();
  assert.equal(clean.counts.levels, 0, `unexpected invalid levels: ${JSON.stringify(clean.fixableLevels)}`);
  assert.equal(clean.counts.moves, 0, `unexpected invalid moves: ${JSON.stringify(clean.conflicting)}`);
});

test('duplicate journal ref is rejected by the unique index at the DB', async () => {
  const refId = `it_dup_${suffix}`;
  await postJournal({
    orgId: orgA,
    date: '2026-12-22',
    memo: `Integrity dup ${suffix}`,
    refType: 'PAYMENT',
    refId,
    lines: [
      { accountId: accA, debit: 1, credit: 0 },
      { accountId: accB, debit: 0, credit: 1 },
    ],
  });
  await assert.rejects(
    () =>
      pool.query(`INSERT INTO journal_entries (id, org_id, entry_date, memo, ref_type, ref_id) VALUES ($1, $2, '2026-12-22', 'dup', 'PAYMENT', $3)`, [
        `it_je_dup_${suffix}`, orgA, refId,
      ]),
    (e: any) => e.code === '23505',
  );
});
