import { db } from '@/lib/db';
import { isSuperadmin } from '@/lib/auth';
import { guard, json, err, readJson } from '@/lib/api';
import { isValidGstin, STATE_CODES } from '@/lib/gst';
import { strictPlan, PLANS } from '@/lib/plans';
import { uploadImage, uploadDataUrls } from '@/lib/images';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'settings:manage');
  if (ctx instanceof Response) return ctx;
  const org = (await db.prepare('SELECT * FROM organizations WHERE id = ?').get(ctx.orgId));
  return json({ org });
}

export async function PATCH(req: Request) {
  const ctx = await guard(req, 'settings:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const gstin = b.gstin !== undefined ? String(b.gstin || '').toUpperCase().trim() || null : undefined;
  if (gstin && !isValidGstin(gstin)) return err('GSTIN format is invalid', 422);
  const stateCode = gstin ? gstin.slice(0, 2) : b.state_code;

  if (b.logo_url !== undefined || b.receipt_theme !== undefined || b.receipt_config !== undefined) {
    const rawLogo = b.logo_url !== undefined ? (b.logo_url ? String(b.logo_url).slice(0, 7_000_000) : '') : undefined;
    // Cloudinary when configured — local data URL otherwise.
    const logo = rawLogo ? await uploadImage(rawLogo) : rawLogo;
    const theme = b.receipt_theme !== undefined ? String(b.receipt_theme).toLowerCase().slice(0, 24) : undefined;
    const uploadedConfig = b.receipt_config ? await uploadDataUrls(b.receipt_config) : b.receipt_config;
    const config = b.receipt_config !== undefined ? (uploadedConfig ? JSON.stringify(uploadedConfig).slice(0, 16_000_000) : null) : undefined;
    (await db.prepare(
      `UPDATE organizations SET logo_url = COALESCE(?, logo_url), receipt_theme = COALESCE(?, receipt_theme), receipt_config = COALESCE(?, receipt_config) WHERE id = ?`,
    ).run(logo ?? null, theme ?? null, config ?? null, ctx.orgId));
    (await writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'RECEIPT_DESIGN_UPDATED', entity: 'organization', entityId: ctx.orgId, details: { theme, hasLogo: logo !== undefined ? !!logo : undefined } }));
    return json({ ok: true });
  }

  if (b.plan !== undefined) {
    // Billing checkout and verified payment webhooks are not implemented yet.
    // Prevent customer-controlled entitlement changes until a payment is
    // verified; platform superadmins retain the operational override path.
    if (!isSuperadmin(ctx.auth)) {
      return err('Self-service plan changes are unavailable until secure checkout is enabled. Contact support to change your plan.', 409);
    }
    const plan = strictPlan(b.plan);
    if (!plan) return err('Invalid plan (GO | PLUS | PRO)', 422);
    (await db.prepare('UPDATE organizations SET plan = ? WHERE id = ?').run(plan, ctx.orgId));
    (await writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PLAN_CHANGED', entity: 'organization', entityId: ctx.orgId, details: { plan } }));
    return json({ ok: true, plan: PLANS[plan] });
  }

  if (b.onboarded_at !== undefined) {
    // Marks the onboarding wizard complete (or reopens it with null).
    (await db.prepare('UPDATE organizations SET onboarded_at = COALESCE(?, onboarded_at) WHERE id = ?').run(
      b.onboarded_at ? String(b.onboarded_at) : null,
      ctx.orgId,
    ));
    return json({ ok: true });
  }

  (await db.prepare(
    `UPDATE organizations SET name = COALESCE(?, name), legal_name = COALESCE(?, legal_name),
      gstin = COALESCE(?, gstin), pan = COALESCE(?, pan), address = COALESCE(?, address),
      state_code = COALESCE(?, state_code), state_name = COALESCE(?, state_name),
      email = COALESCE(?, email), phone = COALESCE(?, phone), website = COALESCE(?, website),
      bank_name = COALESCE(?, bank_name), bank_account = COALESCE(?, bank_account),
      bank_ifsc = COALESCE(?, bank_ifsc), invoice_prefix = COALESCE(?, invoice_prefix),
      fy_start_month = COALESCE(?, fy_start_month)
     WHERE id = ?`,
  ).run(
    b.name ?? null,
    b.legal_name ?? null,
    gstin === undefined ? null : gstin,
    b.pan ?? null,
    b.address ?? null,
    stateCode ?? null,
    stateCode ? STATE_CODES[stateCode] ?? null : b.state_name ?? null,
    b.email ?? null,
    b.phone ?? null,
    b.website ?? null,
    b.bank_name ?? null,
    b.bank_account ?? null,
    b.bank_ifsc ?? null,
    b.invoice_prefix ? String(b.invoice_prefix).slice(0, 10) : null,
    b.fy_start_month != null ? Number(b.fy_start_month) : null,
    ctx.orgId,
  ));
  (await writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'SETTINGS_UPDATED', entity: 'organization', entityId: ctx.orgId }));
  return json({ ok: true });
}
