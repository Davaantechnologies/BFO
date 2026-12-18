import { db } from '@/lib/db';
import { guard, json, err } from '@/lib/api';
import { normalizeScanValue, MAX_SCAN_LENGTH, checkFormat } from '@/lib/scan';

/**
 * Tenant-scoped product lookup for the scan pipeline (spec §9.3).
 * Exact barcode match first, then exact SKU. Never leaks another tenant's
 * product even when the barcode matches.
 */
export async function GET(req: Request) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;

  const code = normalizeScanValue(ctx.url.searchParams.get('code') || '');
  if (!code) return err('Missing code', 400);
  if (code.length > MAX_SCAN_LENGTH) return err('Code too long', 400);

  const fmt = checkFormat(code);
  if (!fmt.valid && fmt.reason) return err(fmt.reason, 422);

  const byBarcode = (await db
    .prepare(
      `SELECT p.*, COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
       FROM products p WHERE p.org_id = ? AND p.barcode = ? LIMIT 1`,
    )
    .get(ctx.orgId, code)) as Record<string, unknown> | undefined;
  if (byBarcode) return json({ product: byBarcode, match: 'barcode', format: fmt.format });

  const bySku = (await db
    .prepare(
      `SELECT p.*, COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
       FROM products p WHERE p.org_id = ? AND p.sku = ? LIMIT 1`,
    )
    .get(ctx.orgId, String(code).toUpperCase())) as Record<string, unknown> | undefined;
  if (bySku) return json({ product: bySku, match: 'sku', format: fmt.format });

  return json({ product: null, match: null, format: fmt.format });
}
