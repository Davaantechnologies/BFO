/**
 * Monetary precision helpers (Core Integrity V1.1).
 *
 * Amounts are stored as NUMERIC(…,2) in Postgres and rounded to two decimals
 * with round2() at the application edge. Comparing rounded floats directly is
 * unsafe (0.01 is not representable), so every balance/precision decision is
 * made in INTEGER PAISA: round to paise once, then compare exact integers.
 * The database trigger uses ROUND(numeric, 2), which is the same rule.
 */

/** Round any finite amount to integer paise (1 ₹ = 100 paise). */
export function toPaisa(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

/** Convert integer paise back to an amount in rupees. */
export function fromPaisa(paisa: number): number {
  return paisa / 100;
}

/**
 * Exact balance rule shared by the app and the DB trigger:
 * both sides must match to the paise and the amount must be positive.
 */
export function isExactlyBalanced(totalDebit: number, totalCredit: number): boolean {
  const d = toPaisa(totalDebit);
  const c = toPaisa(totalCredit);
  return d > 0 && d === c;
}
