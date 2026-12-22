import { db } from '@/lib/db';
import { uploadImage } from '@/lib/images';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { writeAudit } from '@/lib/audit';
import { GST_RATES } from '@/lib/gst';

export async function GET(req: Request) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;
  const q = ctx.url.searchParams.get('q') || '';
  const rows = (
    q
      ? (await db
          .prepare(
            `SELECT p.*, COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
             FROM products p WHERE p.org_id = ? AND (p.name LIKE ? OR p.sku LIKE ? OR p.hsn_code LIKE ? OR p.barcode LIKE ?)
             ORDER BY p.name`,
          )
          .all(ctx.orgId, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`))
      : (await db
          .prepare(
            `SELECT p.*, COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
             FROM products p WHERE p.org_id = ? ORDER BY p.name`,
          )
          .all(ctx.orgId))
  ) as Array<Record<string, unknown>>;
  return json({ products: rows });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'product:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  if (!b.name || !b.sku) return err('Name and SKU are required', 422);
  const sku = String(b.sku).trim().toUpperCase();
  const dup = (await db.prepare('SELECT id FROM products WHERE org_id = ? AND sku = ?').get(ctx.orgId, sku));
  if (dup) return err(`SKU ${sku} already exists`, 409);

  // GST rate must be one the invoicing engine can actually compute with;
  // an unsupported rate would otherwise fail later at invoice time.
  const gstRate = Number(b.gst_rate ?? 0);
  if (!Number.isFinite(gstRate) || !GST_RATES.includes(gstRate)) {
    return err(`GST rate must be one of: ${GST_RATES.join(', ')}`, 422);
  }

  let imageUrl = b.image_url || null;
  if (b.image_file && typeof b.image_file === 'string') {
    if (!b.image_file.startsWith('data:image/')) return err('Product image must be an image data URL', 422);
    if (b.image_file.length > 700_000) return err('Image too large (max ~500KB)', 422);
    // Cloudinary when configured (only the CDN URL is stored); data URL otherwise.
    imageUrl = await uploadImage(b.image_file);
  }

  const id = newId('prd');
  (await db.prepare(
    `INSERT INTO products (id, org_id, sku, name, description, hsn_code, unit, gst_rate, sale_price,
       purchase_price, opening_stock, reorder_level, image_url, barcode)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    ctx.orgId,
    sku,
    String(b.name).trim(),
    b.description || null,
    b.hsn_code || null,
    b.unit || 'PCS',
    gstRate,
    Number(b.sale_price) || 0,
    Number(b.purchase_price) || 0,
    Number(b.opening_stock) || 0,
    Number(b.reorder_level) || 0,
    imageUrl,
    b.barcode ? String(b.barcode).trim().toUpperCase().slice(0, 32) : null,
  ));
  // opening stock into default warehouse
  const opening = Number(b.opening_stock) || 0;
  if (opening > 0) {
    const wh = (await db
      .prepare('SELECT id FROM warehouses WHERE org_id = ? ORDER BY is_default DESC LIMIT 1')
      .get(ctx.orgId)) as { id: string } | undefined;
    if (wh) {
      (await db.prepare(
        'INSERT INTO inventory_levels (id, org_id, product_id, warehouse_id, qty) VALUES (?, ?, ?, ?, ?)',
      ).run(newId('inv'), ctx.orgId, id, wh.id, opening));
      (await db.prepare(
        `INSERT INTO stock_moves (id, org_id, product_id, warehouse_id, delta, reason, note, created_by)
         VALUES (?, ?, ?, ?, ?, 'OPENING', 'Opening balance', ?)`,
      ).run(newId('sm'), ctx.orgId, id, wh.id, opening, ctx.auth.user.id));
    }
  }
  (await writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PRODUCT_CREATED', entity: 'product', entityId: id, details: { sku, name: b.name } }));
  return json({ id }, 201);
}
