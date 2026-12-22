/**
 * Subscription plans (Go / Plus / Pro) and backend entitlement checks.
 * Per spec §6: quotas and limits are enforced by the backend, not the UI.
 * Commercial pricing is configurable — these are the working entitlements.
 */
import { db } from './db';
import { round2 } from './format';

export type PlanCode = 'GO' | 'PLUS' | 'PRO';

export interface PlanDef {
  code: PlanCode;
  label: string;
  blurb: string;
  /** Purchase-bill extractions (OCR) allowed per calendar month. */
  ocrPerMonth: number;
  /** Staff logins (memberships) allowed, including the owner. */
  staffSeats: number;
  /** Warehouses / locations allowed. */
  warehouses: number;
}

export const PLANS: Record<PlanCode, PlanDef> = {
  GO: {
    code: 'GO',
    label: 'Go',
    blurb: 'Essential day-to-day billing and business records.',
    ocrPerMonth: 20,
    staffSeats: 2,
    warehouses: 1,
  },
  PLUS: {
    code: 'PLUS',
    label: 'Plus',
    blurb: 'Growth plan — more automation, visibility and capacity.',
    ocrPerMonth: 200,
    staffSeats: 6,
    warehouses: 3,
  },
  PRO: {
    code: 'PRO',
    label: 'Pro',
    blurb: 'Advanced usage — more users, locations and headroom.',
    ocrPerMonth: 10000,
    staffSeats: 100,
    warehouses: 50,
  },
};

export function normalizePlan(value: unknown): PlanCode {
  const v = String(value || '').toUpperCase();
  return v === 'GO' || v === 'PRO' ? v : 'PLUS';
}

/**
 * Strict plan parsing for API input: invalid values return null so callers can
 * reject with 422 instead of silently defaulting a workspace to PLUS.
 */
export function strictPlan(value: unknown): PlanCode | null {
  const v = String(value ?? '').trim().toUpperCase();
  return v === 'GO' || v === 'PLUS' || v === 'PRO' ? v : null;
}

export async function planOf(orgId: string): Promise<PlanDef>{
  const row = (await db.prepare('SELECT plan FROM organizations WHERE id = ?').get(orgId)) as
    | { plan: string | null }
    | undefined;
  return PLANS[normalizePlan(row?.plan)];
}

export function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

export async function ocrUsage(orgId: string): Promise<{ period: string; used: number; limit: number }> {
  const period = currentPeriod();
  const row = (await db
    .prepare('SELECT count FROM ocr_usage WHERE org_id = ? AND period = ?')
    .get(orgId, period)) as { count: number } | undefined;
  return { period, used: row?.count ?? 0, limit: (await planOf(orgId)).ocrPerMonth };
}

/** Returns null when allowed, otherwise a user-facing quota error message. */
export async function checkOcrQuota(orgId: string): Promise<string | null> {
  const u = (await ocrUsage(orgId));
  if (u.used >= u.limit) {
    return `OCR quota reached for ${u.period}: ${u.used}/${u.limit} on the ${(await planOf(orgId)).label} plan. Upgrade the plan or enter bills manually.`;
  }
  return null;
}

export async function bumpOcrUsage(orgId: string): Promise<void>{
  const period = currentPeriod();
  (await db.prepare(
    `INSERT INTO ocr_usage (org_id, period, count) VALUES (?, ?, 1)
     ON CONFLICT(org_id, period) DO UPDATE SET count = ocr_usage.count + 1`,
  ).run(orgId, period));
}

export async function staffSeatUsage(orgId: string): Promise<{ used: number; limit: number }> {
  const used = (
    (await db.prepare("SELECT COUNT(*) c FROM memberships WHERE org_id = ? AND status = 'ACTIVE'").get(orgId)) as { c: number }
  ).c;
  return { used, limit: (await planOf(orgId)).staffSeats };
}

/** null when a new seat is allowed, otherwise the error message. */
export async function checkStaffSeat(orgId: string): Promise<string | null> {
  const s = (await staffSeatUsage(orgId));
  if (s.used >= s.limit) {
    return `Staff seat limit reached (${s.used}/${s.limit}) on the ${(await planOf(orgId)).label} plan. Upgrade to invite more people.`;
  }
  return null;
}

export async function warehouseUsage(orgId: string): Promise<{ used: number; limit: number }> {
  const used = (
    (await db.prepare('SELECT COUNT(*) c FROM warehouses WHERE org_id = ?').get(orgId)) as { c: number }
  ).c;
  return { used, limit: (await planOf(orgId)).warehouses };
}

export async function checkWarehouseLimit(orgId: string): Promise<string | null> {
  const w = (await warehouseUsage(orgId));
  if (w.used >= w.limit) {
    return `Warehouse limit reached (${w.used}/${w.limit}) on the ${(await planOf(orgId)).label} plan. Upgrade for more locations.`;
  }
  return null;
}

/** Snapshot for the settings screen. */
export async function planSnapshot(orgId: string): Promise<{
  plan: PlanDef;
  ocr: { used: number; limit: number; period: string };
  seats: { used: number; limit: number };
  warehouses: { used: number; limit: number };
}> {
  const ocr = (await ocrUsage(orgId));
  return {
    plan: (await planOf(orgId)),
    ocr: { used: ocr.used, limit: ocr.limit, period: ocr.period },
    seats: (await staffSeatUsage(orgId)),
    warehouses: (await warehouseUsage(orgId)),
  };
}
