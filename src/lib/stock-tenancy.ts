/**
 * Stock tenancy audit + repair (Core Integrity V1.1).
 *
 * The same-tenant foreign keys on inventory_levels/stock_moves were added
 * NOT VALID so legacy rows are not scanned at migration time. This module
 * classifies those legacy rows:
 *
 *  - FIXABLE:     org_id disagrees with the row's product, but product and
 *                 warehouse belong to the same organisation — realigning
 *                 org_id preserves the stock/move and makes the row valid.
 *  - CONFLICTING: product and warehouse belong to different organisations —
 *                 no safe automatic repair exists; listed for a human
 *                 decision (never auto-deleted).
 *
 * After `repairFixable()` the audit returns clean and the migration's
 * VALIDATE step can lock the constraints in.
 */
import { db, tx } from './db';

export interface TenancyOffender {
  id: string;
  org_id: string;
  product_id: string;
  warehouse_id: string | null;
  product_org: string;
  warehouse_org: string | null;
  qty?: number;
  delta?: number;
}

export interface TenancyReport {
  fixableLevels: TenancyOffender[];
  fixableMoves: TenancyOffender[];
  conflicting: TenancyOffender[];
  counts: { levels: number; moves: number; fixable: number; conflicting: number };
  clean: boolean;
}

const LEVEL_SELECT = `
  SELECT l.id, l.org_id, l.product_id, l.warehouse_id, l.qty,
         p.org_id AS product_org, w.org_id AS warehouse_org
  FROM inventory_levels l
  JOIN products p ON p.id = l.product_id
  LEFT JOIN warehouses w ON w.id = l.warehouse_id
  WHERE l.org_id <> p.org_id
     OR (l.warehouse_id IS NOT NULL AND l.org_id <> w.org_id)`;

const MOVE_SELECT = `
  SELECT m.id, m.org_id, m.product_id, m.warehouse_id, m.delta,
         p.org_id AS product_org, w.org_id AS warehouse_org
  FROM stock_moves m
  JOIN products p ON p.id = m.product_id
  LEFT JOIN warehouses w ON w.id = m.warehouse_id
  WHERE m.org_id <> p.org_id
     OR (m.warehouse_id IS NOT NULL AND m.org_id <> w.org_id)`;

/** Rows whose product+warehouse agree with each other (org_id just drifted). */
function isFixable(o: TenancyOffender): boolean {
  if (o.warehouse_id && o.warehouse_org && o.warehouse_org !== o.product_org) return false;
  return o.org_id !== o.product_org;
}

export async function auditStockTenancy(): Promise<TenancyReport> {
  const levels = (await db.prepare(LEVEL_SELECT).all()) as TenancyOffender[];
  const moves = (await db.prepare(MOVE_SELECT).all()) as TenancyOffender[];

  const fixableLevels = levels.filter(isFixable);
  const fixableMoves = moves.filter(isFixable);
  const conflicting = [
    ...levels.filter((o) => !isFixable(o)),
    ...moves.filter((o) => !isFixable(o)),
  ];
  return {
    fixableLevels,
    fixableMoves,
    conflicting,
    counts: {
      levels: levels.length,
      moves: moves.length,
      fixable: fixableLevels.length + fixableMoves.length,
      conflicting: conflicting.length,
    },
    clean: levels.length === 0 && moves.length === 0,
  };
}

/**
 * Realign org_id on rows where product and warehouse already agree.
 * Data-preserving (no qty/history is deleted). Returns rows affected.
 * Conflicting rows are never touched.
 */
export async function repairFixable(): Promise<{ levels: number; moves: number }> {
  return tx(async () => {
    const levels = (await db
      .prepare(
        `UPDATE inventory_levels l
           SET org_id = p.org_id
           FROM products p
           WHERE p.id = l.product_id
             AND (l.warehouse_id IS NULL OR EXISTS (
               SELECT 1 FROM warehouses w WHERE w.id = l.warehouse_id AND w.org_id = p.org_id))
             AND l.org_id <> p.org_id
           RETURNING l.id`,
      )
      .all()) as Array<{ id: string }>;
    const moves = (await db
      .prepare(
        `UPDATE stock_moves m
           SET org_id = p.org_id
           FROM products p
           WHERE p.id = m.product_id
             AND (m.warehouse_id IS NULL OR EXISTS (
               SELECT 1 FROM warehouses w WHERE w.id = m.warehouse_id AND w.org_id = p.org_id))
             AND m.org_id <> p.org_id
           RETURNING m.id`,
      )
      .all()) as Array<{ id: string }>;
    return { levels: levels.length, moves: moves.length };
  });
}
