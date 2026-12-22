/**
 * CLI: audit cross-tenant stock rows left behind before the same-tenant FKs.
 *
 *   npm run stock:audit             report only (exit 1 if dirty)
 *   npm run stock:audit -- --repair also realign FIXABLE rows (org_id drift
 *                                    where product+warehouse agree), then
 *                                    re-audit; conflicting rows are listed
 *                                    for a human and never auto-deleted.
 *
 * After a clean audit, run `npm run db:migrate` — the migration validates
 * (locks in) the same-tenant foreign keys automatically.
 */
import { auditStockTenancy, repairFixable, type TenancyOffender } from '../src/lib/stock-tenancy';

function printRows(label: string, rows: TenancyOffender[]) {
  if (rows.length === 0) return;
  console.log(`\n${label} (${rows.length}):`);
  for (const r of rows.slice(0, 20)) {
    console.log(
      `  id=${r.id} org=${r.org_id} product=${r.product_id}(org=${r.product_org})` +
        ` warehouse=${r.warehouse_id ?? '-'}(org=${r.warehouse_org ?? '-'})` +
        ` qty=${r.qty ?? '-'} delta=${r.delta ?? '-'}`,
    );
  }
  if (rows.length > 20) console.log(`  … and ${rows.length - 20} more`);
}

async function main() {
  const repair = process.argv.includes('--repair');
  if (repair) {
    const fixed = await repairFixable();
    console.log(`[stock:audit] repaired (org_id realigned): levels=${fixed.levels} moves=${fixed.moves}`);
  }

  const report = await auditStockTenancy();
  console.log(
    `[stock:audit] invalid rows: levels=${report.counts.levels} moves=${report.counts.moves} ` +
      `(fixable=${report.counts.fixable} conflicting=${report.counts.conflicting})`,
  );
  if (report.clean) {
    console.log('[stock:audit] CLEAN — run `npm run db:migrate` to validate the same-tenant FKs.');
    return;
  }
  printRows('Fixable (re-run with --repair)', [
    ...report.fixableLevels,
    ...report.fixableMoves,
  ]);
  printRows('Conflicting — needs a human decision (never auto-deleted)', report.conflicting);
  process.exitCode = 1;
}

main().catch((e) => {
  console.error('[stock:audit] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
