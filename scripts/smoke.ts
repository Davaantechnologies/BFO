/**
 * BFO end-to-end smoke suite — run against a live server:
 *
 *   npm run build && npm start &
 *   npx tsx scripts/seed.ts --force   # optional clean data
 *   npx tsx scripts/smoke.ts
 *
 * Covers: auth + RBAC, billing (incl. POS checkout), purchases + duplicate
 * detection, products + barcode, expenses + P&L, reports incl. Z-report,
 * GST, insights + AI fallbacks, OCR, notifications, plan entitlements,
 * team, settings, audit. Exits non-zero on any failure.
 */
import type { IncomingHttpHeaders } from 'node:http';

const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:3000';
let passed = 0;
let failed = 0;
const failures: string[] = [];

function t(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

class Client {
  cookie = '';
  async req(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; json: any; text: string; headers: Headers }> {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
      headers.origin = new URL(BASE).origin;
    }
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.getSetCookie?.() ?? [];
    for (const c of sc) {
      const pair = c.split(';')[0];
      if (pair.startsWith('bfo_session=')) this.cookie = pair;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* html */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
}

async function login(email: string, password = 'demo123'): Promise<Client> {
  const c = new Client();
  const r = await c.req('POST', '/api/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status} ${r.text.slice(0, 180)}`);
  return c;
}

function uniq(): string {
  return `smoke${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

async function page(c: Client, path: string, marker: string): Promise<void> {
  const r = await c.req('GET', path);
  t(`page ${path}`, r.status === 200 && r.text.includes(marker), `status ${r.status}`);
}

async function main() {
  console.log(`— smoke against ${BASE} —`);

  // ===== health =====
  const healthRes = await fetch(`${BASE}/api/health`);
  const healthJson = (await healthRes.json().catch(() => ({}))) as { status?: string };
  t('health endpoint reports ok', healthRes.status === 200 && healthJson.status === 'ok', String(healthRes.status));

  // ===== security headers =====
  const hdrRes = await fetch(`${BASE}/login`);
  t(
    'security headers present',
    hdrRes.headers.get('x-content-type-options') === 'nosniff' &&
      hdrRes.headers.get('x-frame-options') === 'DENY' &&
      !!hdrRes.headers.get('referrer-policy') &&
      !!hdrRes.headers.get('permissions-policy') &&
      !!hdrRes.headers.get('strict-transport-security'),
    `nosniff=${hdrRes.headers.get('x-content-type-options')} frame=${hdrRes.headers.get('x-frame-options')}`,
  );

  // ===== auth =====
  const owner = await login('owner@demo.com');
  t('login owner', true);
  const me = await owner.req('GET', '/api/auth/me');
  t('auth/me', me.status === 200 && !!me.json?.user?.email, JSON.stringify(me.json).slice(0, 80));
  t(
    'authenticated JSON responses are not cacheable',
    (me.headers.get('cache-control') || '').includes('no-store'),
    String(me.headers.get('cache-control')),
  );
  const originlessWrite = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'nobody@example.invalid', password: 'invalid' }),
  });
  t('production rejects originless state-changing requests', originlessWrite.status === 403, String(originlessWrite.status));

  // ===== pages render =====
  await page(owner, '/dashboard', 'Revenue (30d)');
  await page(owner, '/pos', 'POS Billing');
  await page(owner, '/expenses', 'Record expense');
  await page(owner, '/assistant', 'AI Assistant');
  await page(owner, '/insights', 'AI insights');
  await page(owner, '/invoices', 'Invoices');
  await page(owner, '/purchases/ocr', 'OCR');
  await page(owner, '/products', 'Products');
  await page(owner, '/customers', 'Customers');
  await page(owner, '/suppliers', 'Suppliers');
  await page(owner, '/inventory', 'Inventory');
  await page(owner, '/accounting', 'Accounting');
  await page(owner, '/gst', 'GST');
  await page(owner, '/team', 'Team');
  await page(owner, '/settings', 'Workspace settings');

  // ===== products + barcode =====
  const prods = await owner.req('GET', '/api/products');
  const withBarcode = (prods.json?.products || []).filter((p: any) => p.barcode);
  t('products have barcodes', prods.status === 200 && withBarcode.length > 0, `${withBarcode.length} barcoded`);
  const bc = withBarcode[0]?.barcode || '';
  const search = await owner.req('GET', `/api/products?q=${encodeURIComponent(bc)}`);
  t('barcode search finds product', (search.json?.products || []).some((p: any) => p.barcode === bc));

  // ===== scanner pipeline (BFO Smart Scanning) =====
  const scanHit = await owner.req('GET', `/api/products/scan?code=${encodeURIComponent(bc)}`);
  t(
    'scan lookup matches exact barcode',
    scanHit.status === 200 && scanHit.json?.match === 'barcode' && scanHit.json?.product?.id === withBarcode[0]?.id,
    `${scanHit.status} ${scanHit.json?.match}`,
  );
  const scanSku = await owner.req('GET', `/api/products/scan?code=${encodeURIComponent(String(withBarcode[0]?.sku || '').toUpperCase())}`);
  t('scan lookup falls back to SKU', scanSku.status === 200 && scanSku.json?.match === 'sku', `${scanSku.json?.match}`);
  const scanMiss = await owner.req('GET', '/api/products/scan?code=NO-SUCH-CODE-999');
  t('scan lookup unknown code → no product', scanMiss.status === 200 && !scanMiss.json?.product, `${scanMiss.status}`);
  const scanBig = await owner.req('GET', `/api/products/scan?code=${'9'.repeat(120)}`);
  t('scan lookup rejects oversized payload', scanBig.status === 400 || scanBig.status === 422, `${scanBig.status}`);
  const sku = `SMK-${uniq().toUpperCase()}`;
  const created = await owner.req('POST', '/api/products', {
    sku,
    name: 'Smoke Test Widget',
    sale_price: 199,
    gst_rate: 18,
    barcode: '8909999999999',
  });
  t('product create', created.status === 201, String(created.status));
  const dupSku = await owner.req('POST', '/api/products', { sku, name: 'dup' });
  t('duplicate SKU → 409', dupSku.status === 409, String(dupSku.status));

  // ===== POS checkout (server-confirmed payment) =====
  const posProduct = withBarcode[0];
  const posInv = await owner.req('POST', '/api/invoices', {
    items: [{ product_id: posProduct.id, description: posProduct.name, qty: 2, unit_price: posProduct.sale_price, gst_rate: posProduct.gst_rate }],
    customer_name: 'Walk-in Customer',
    status: 'SENT',
    payment_mode: 'UPI',
    pay_now: true,
    issue_date: new Date().toISOString().slice(0, 10),
  });
  t('POS checkout creates invoice', posInv.status === 201, `${posInv.status} ${JSON.stringify(posInv.json).slice(0, 120)}`);
  const posFull = await owner.req('GET', `/api/invoices/${posInv.json?.id}`);
  t(
    'POS invoice fully paid + mode stored',
    posFull.status === 200 &&
      posFull.json?.invoice?.amount_paid === posFull.json?.invoice?.total &&
      posFull.json?.invoice?.payment_mode === 'UPI',
    `paid=${posFull.json?.invoice?.amount_paid} total=${posFull.json?.invoice?.total} mode=${posFull.json?.invoice?.payment_mode}`,
  );
  t('POS receipt has items', (posFull.json?.items || []).length === 1);

  // ===== POS held draft =====
  const heldPos = await owner.req('POST', '/api/invoices', {
    items: [{ product_id: posProduct.id, description: posProduct.name, qty: 1, unit_price: posProduct.sale_price, gst_rate: posProduct.gst_rate }],
    customer_name: 'Walk-in Customer',
    status: 'DRAFT',
    issue_date: new Date().toISOString().slice(0, 10),
  });
  t('POS hold creates draft invoice', heldPos.status === 201, `${heldPos.status} ${JSON.stringify(heldPos.json).slice(0, 120)}`);
  const heldFull = await owner.req('GET', `/api/invoices/${heldPos.json?.id}`);
  t(
    'POS held draft is not paid',
    heldFull.status === 200 &&
      heldFull.json?.invoice?.status === 'DRAFT' &&
      Number(heldFull.json?.invoice?.amount_paid || 0) === 0,
    `status=${heldFull.json?.invoice?.status} paid=${heldFull.json?.invoice?.amount_paid}`,
  );

  // ===== Z-report =====
  const z = await owner.req('GET', '/api/reports/zreport');
  t(
    'Z-report counts today sales',
    z.status === 200 && z.json?.sales?.count >= 1 && typeof z.json?.sales?.total === 'number',
    JSON.stringify(z.json?.sales).slice(0, 100),
  );

  // ===== stock guard: manual adjustments may not go below zero =====
  const negAdj = await owner.req('POST', '/api/inventory', {
    product_id: posProduct.id,
    delta: -100000,
    note: 'Smoke negative guard',
  });
  t('negative stock adjustment rejected (422)', negAdj.status === 422, String(negAdj.status));

  // ===== journal balance rules (V1.1: app rule == DB rule, exact to the paise) =====
  const jAccts = await owner.req('GET', '/api/accounts');
  const jList = (jAccts.json?.accounts ?? []) as Array<{ id: string }>;
  t('journal test has two accounts', jList.length >= 2, `n=${jList.length}`);
  const jEmpty = await owner.req('POST', '/api/journal', { memo: 'Smoke empty entry', lines: [] });
  t('journal needs at least two lines (422)', jEmpty.status === 422, String(jEmpty.status));
  const jOff = await owner.req('POST', '/api/journal', {
    memo: 'Smoke paise imbalance',
    lines: [
      { account_id: jList[0]?.id, debit: 100, credit: 0 },
      { account_id: jList[1]?.id, debit: 0, credit: 99.99 },
    ],
  });
  t('₹0.01 imbalance rejected (422)', jOff.status === 422, String(jOff.status));
  const jOk = await owner.req('POST', '/api/journal', {
    memo: 'Smoke balanced entry',
    lines: [
      { account_id: jList[0]?.id, debit: 50, credit: 0 },
      { account_id: jList[1]?.id, debit: 0, credit: 50 },
    ],
  });
  t('balanced journal posts (201)', jOk.status === 201, `${jOk.status} ${JSON.stringify(jOk.json).slice(0, 80)}`);

  // ===== classic invoice lifecycle =====
  const inv = await owner.req('POST', '/api/invoices', {
    items: [{ description: 'Consulting retainer', qty: 1, unit_price: 25000, gst_rate: 18 }],
    customer_name: 'Smoke Customer',
    status: 'SENT',
  });
  t('invoice create', inv.status === 201, String(inv.status));
  const invId = inv.json?.id;
  const invPre = await owner.req('GET', `/api/invoices/${invId}`);
  const outstanding = Number(invPre.json?.invoice?.total) - Number(invPre.json?.invoice?.amount_paid);
  const pay = await owner.req('POST', `/api/invoices/${invId}/pay`, { amount: outstanding, mode: 'CASH' });
  t('invoice pay', pay.status === 201, String(pay.status));
  const invAfter = await owner.req('GET', `/api/invoices/${invId}`);
  t('invoice marked paid', invAfter.json?.invoice?.amount_paid === invAfter.json?.invoice?.total);

  // ===== cross-tenant isolation (second synthetic organization) =====
  const xt = new Client();
  const xtReg = await xt.req('POST', '/api/auth/register', {
    name: 'Isolation Co',
    email: `${uniq()}@example.com`,
    password: 'test1234',
    orgName: 'Isolation Co Pvt',
    stateCode: '27',
  });
  t('second org registers', xtReg.status === 201, String(xtReg.status));
  // Cross-tenant warehouse: an id owned by this workspace must never be
  // usable from another (stock writes were unscoped before Core Integrity V1).
  const xtWhList = await xt.req('GET', '/api/warehouses');
  let xtWhId = (xtWhList.json?.warehouses ?? [])[0]?.id as string | undefined;
  if (!xtWhId) {
    const xtWhCreate = await xt.req('POST', '/api/warehouses', { name: 'Isolation WH' });
    xtWhId = xtWhCreate.json?.id as string | undefined;
  }
  const xtWhAdj = await owner.req('POST', '/api/inventory', {
    product_id: posProduct.id,
    warehouse_id: xtWhId ?? '',
    delta: 5,
    note: 'Cross-tenant probe',
  });
  t(
    'cross-tenant warehouse adjustment blocked (404)',
    xtWhAdj.status === 404,
    `${xtWhAdj.status} wh=${xtWhId ? 'present' : 'missing'}`,
  );
  const xtSettingsBeforePlan = await xt.req('GET', '/api/settings');
  const unpaidUpgrade = await xt.req('PATCH', '/api/settings', { plan: 'PRO' });
  const xtSettingsAfterPlan = await xt.req('GET', '/api/settings');
  t(
    'customer owner cannot self-upgrade without verified checkout (409)',
    unpaidUpgrade.status === 409 &&
      xtSettingsBeforePlan.status === 200 &&
      xtSettingsAfterPlan.status === 200 &&
      xtSettingsAfterPlan.json?.org?.plan === xtSettingsBeforePlan.json?.org?.plan,
    `status=${unpaidUpgrade.status} plan=${xtSettingsAfterPlan.json?.org?.plan}`,
  );
  const xtInvoice = await xt.req('GET', `/api/invoices/${invId}`);
  t('cross-tenant invoice read blocked (404)', xtInvoice.status === 404, String(xtInvoice.status));
  const xtList = await xt.req('GET', '/api/invoices');
  t(
    'cross-tenant invoice list isolated',
    xtList.status === 200 && !(xtList.json?.invoices ?? []).some((i: { id?: string }) => i.id === invId),
    `${xtList.status} n=${(xtList.json?.invoices ?? []).length}`,
  );
  const xtCustomers = await xt.req('GET', '/api/customers');
  t(
    'cross-tenant customers isolated',
    xtCustomers.status === 200 && (xtCustomers.json?.customers ?? []).length === 0,
    String((xtCustomers.json?.customers ?? []).length),
  );

  // ===== purchases + duplicate detection =====
  const supplierGstin = '27AAECS1234M1ZQ';
  const billNo = `SMK/${Date.now().toString(36).toUpperCase()}`;
  const pur = await owner.req('POST', '/api/purchases', {
    supplier_name: 'Sharma Electricals & Co',
    supplier_gstin: supplierGstin,
    invoice_date: new Date().toISOString().slice(0, 10),
    number: billNo,
    items: [{ description: 'LED Panel', qty: 10, unit_price: 385, gst_rate: 18 }],
  });
  t('purchase create', pur.status === 201, `${pur.status} ${JSON.stringify(pur.json).slice(0, 100)}`);
  const purDup = await owner.req('POST', '/api/purchases', {
    supplier_name: 'Sharma Electricals & Co',
    supplier_gstin: supplierGstin,
    invoice_date: new Date().toISOString().slice(0, 10),
    number: billNo,
    items: [{ description: 'LED Panel', qty: 10, unit_price: 385, gst_rate: 18 }],
  });
  t(
    'duplicate supplier bill → 409',
    purDup.status === 409 && purDup.json?.code === 'DUPLICATE_PURCHASE',
    `${purDup.status} ${purDup.json?.code || ''}`,
  );
  const purForce = await owner.req('POST', '/api/purchases', {
    supplier_name: 'Sharma Electricals & Co',
    supplier_gstin: supplierGstin,
    invoice_date: new Date().toISOString().slice(0, 10),
    number: billNo,
    force: true,
    items: [{ description: 'LED Panel', qty: 5, unit_price: 385, gst_rate: 18 }],
  });
  t('force override posts duplicate', purForce.status === 201, String(purForce.status));

  // ===== expenses + P&L =====
  const pnlBefore = await owner.req('GET', '/api/reports/pnl');
  const expBefore = Number(pnlBefore.json?.totalExpense ?? 0);
  const exp = await owner.req('POST', '/api/expenses', {
    spent_date: new Date().toISOString().slice(0, 10),
    category_code: '5300',
    amount: 1500,
    mode: 'BANK',
    payee: 'Meta Ads',
  });
  t('expense create', exp.status === 201, `${exp.status} ${JSON.stringify(exp.json).slice(0, 100)}`);
  const pnlAfter = await owner.req('GET', '/api/reports/pnl');
  const expAfter = Number(pnlAfter.json?.totalExpense ?? 0);
  t('P&L expense increased', expAfter >= expBefore + 1500, `${expBefore} → ${expAfter}`);
  const expList = await owner.req('GET', '/api/expenses');
  t('expense listed', expList.status === 200 && (expList.json?.expenses || []).some((e: any) => e.id === exp.json?.id));
  const rev = await owner.req('DELETE', `/api/expenses/${exp.json?.id}`);
  t('expense reverse', rev.status === 200, String(rev.status));
  const revAgain = await owner.req('DELETE', `/api/expenses/${exp.json?.id}`);
  t('double reverse → 409', revAgain.status === 409, String(revAgain.status));
  const pnlReverted = await owner.req('GET', '/api/reports/pnl');
  const expReverted = Number(pnlReverted.json?.totalExpense ?? 0);
  t('P&L after reversal ≈ before', Math.abs(expReverted - expBefore) < 0.01, `${expBefore} vs ${expReverted}`);

  // ===== notifications =====
  const ntf = await owner.req('GET', '/api/notifications');
  t(
    'notifications endpoint works',
    ntf.status === 200 && Array.isArray(ntf.json?.notifications) && typeof ntf.json?.unread === 'number',
    JSON.stringify({ s: ntf.status, n: ntf.json?.notifications?.length, u: ntf.json?.unread }),
  );
  const ntfRead = await owner.req('POST', '/api/notifications', { all: true });
  t('mark all read', ntfRead.status === 200);
  const ntf2 = await owner.req('GET', '/api/notifications');
  t('unread cleared', ntf2.json?.unread === 0, String(ntf2.json?.unread));

  // ===== reports =====
  for (const r of ['pnl', 'trial-balance', 'balance-sheet']) {
    const rr = await owner.req('GET', `/api/reports/${r}`);
    t(`report ${r}`, rr.status === 200 && rr.json && !rr.json.error, String(rr.status));
  }
  const accts = await owner.req('GET', '/api/accounts');
  const firstAcct = (accts.json?.accounts || [])[0]?.id;
  const ledger = await owner.req('GET', `/api/reports/ledger?account_id=${firstAcct || ''}`);
  t('report ledger', ledger.status === 200 && !!ledger.json, String(ledger.status));

  // ===== GST =====
  for (const r of ['gstr1', 'gstr3b', 'itc']) {
    const rr = await owner.req('GET', `/api/gst/${r}`);
    t(`gst ${r}`, rr.status === 200 && rr.json && !rr.json.error, String(rr.status));
  }

  // ===== insights + AI fallbacks (no key configured) =====
  const ins = await owner.req('GET', '/api/insights');
  t('rule insights', ins.status === 200 && (ins.json?.insights || []).length > 0);
  t('ai flag exposed', ins.json?.ai && typeof ins.json.ai.enabled === 'boolean');
  const gen = await owner.req('POST', '/api/insights/generate');
  t('AI generate → clean 400 without key', gen.status === 400 && gen.json?.code === 'AI_DISABLED', `${gen.status}`);
  const asst = await owner.req('POST', '/api/assistant', { question: 'how much is overdue?' });
  t('assistant → clean 400 without key', asst.status === 400 && asst.json?.code === 'AI_DISABLED', `${asst.status}`);

  // ===== OCR =====
  const sample = await owner.req('POST', '/api/ocr', { sample: true });
  t('OCR sample parses 3 items', sample.status === 200 && sample.json?.items?.length === 3, String(sample.json?.items?.length));
  const ocrText = await owner.req('POST', '/api/ocr', {
    text: 'TAX INVOICE\nSupplier: Test Suppliers\nGSTIN: 27AAECS1234M1ZQ\nInvoice No: T/001\nDate: 05-12-2026\nLine items:\nWidget | HSN 9999 | 2 PCS x 100.00 | 18% = 360.00\nTaxable Value: 200.00\nTotal Tax: 36.00\nGrand Total: 236.00',
  });
  t('OCR text extraction', ocrText.status === 200 && ocrText.json?.mode === 'parsed');

  // ===== plan entitlements =====
  const planGo = await owner.req('PATCH', '/api/settings', { plan: 'GO' });
  t('switch plan → GO', planGo.status === 200 && planGo.json?.plan?.label === 'Go', JSON.stringify(planGo.json).slice(0, 80));
  const wh = await owner.req('POST', '/api/warehouses', { name: `Smoke WH ${uniq()}` });
  t('GO warehouse limit → 402', wh.status === 402 && wh.json?.code === 'PLAN_LIMIT', `${wh.status} ${wh.json?.code || wh.json?.error || ''}`);
  const seat = await owner.req('POST', '/api/team', { email: `${uniq()}@example.com`, role: 'STAFF' });
  t('GO staff seat limit → 402', seat.status === 402 && seat.json?.code === 'PLAN_LIMIT', `${seat.status} ${seat.json?.code || ''}`);
  const planPlus = await owner.req('PATCH', '/api/settings', { plan: 'PLUS' });
  t('switch plan → PLUS', planPlus.status === 200 && planPlus.json?.plan?.label === 'Plus');
  // Count-aware so repeated runs stay deterministic: create while below the
  // PLUS cap of3, otherwise assert the cap itself enforces (402 PLAN_LIMIT).
  const whList = await owner.req('GET', '/api/warehouses');
  const whCount = (whList.json?.warehouses ?? whList.json ?? []).length;
  const wh2 = await owner.req('POST', '/api/warehouses', { name: `Smoke WH2 ${uniq()}` });
  t(
    'PLUS warehouse rule (allow below cap / cap enforced)',
    whCount < 3 ? wh2.status === 201 : wh2.status === 402 && wh2.json?.code === 'PLAN_LIMIT',
    `count=${whCount} status=${wh2.status}`,
  );

  // ===== team invite (after plan restored) =====
  const invite = await owner.req('POST', '/api/team', { email: `${uniq()}@example.com`, role: 'STAFF' });
  t('team invite returns temp password', invite.status === 201 && !!invite.json?.tempPassword, `${invite.status}`);

  // ===== settings =====
  const st = await owner.req('PATCH', '/api/settings', { name: 'Aurora Traders Pvt Ltd' });
  t('settings update', st.status === 200 && st.json?.ok === true);

  // ===== audit =====
  const audit = await owner.req('GET', '/api/audit?limit=5');
  t('audit trail populated', audit.status === 200 && (audit.json?.entries || []).length > 0, String(audit.json?.entries?.length));

  // ===== RBAC =====
  const staff = await login('staff@demo.com');
  const staffTeam = await staff.req('POST', '/api/team', { email: 'x@example.com', role: 'STAFF' });
  t('staff cannot invite (403)', staffTeam.status === 403, String(staffTeam.status));
  const staffSettings = await staff.req('PATCH', '/api/settings', { name: 'Hacked' });
  t('staff cannot change settings (403)', staffSettings.status === 403, String(staffSettings.status));
  const staffExpense = await staff.req('POST', '/api/expenses', { spent_date: '2026-12-01', category_code: '5900', amount: 10 });
  t('staff cannot post expense (403)', staffExpense.status === 403, String(staffExpense.status));

  // ===== platform admin (superadmin portal) =====
  const adminOverview = await owner.req('GET', '/api/admin/overview');
  t('admin overview (owner is superadmin)', adminOverview.status === 200 && typeof adminOverview.json?.orgs?.total === 'number', String(adminOverview.status));
  t(
    'overview analytics fields (signups/collected/trials/MRR inputs)',
    typeof adminOverview.json?.signups?.d30 === 'number' &&
      typeof adminOverview.json?.signups?.d7 === 'number' &&
      typeof adminOverview.json?.revenue?.collected === 'number' &&
      typeof adminOverview.json?.trials?.expiringSoon === 'number' &&
      typeof adminOverview.json?.activeByPlan === 'object',
    JSON.stringify(Object.keys(adminOverview.json || {})).slice(0, 120),
  );
  const adminOrgs = await owner.req('GET', '/api/admin/orgs');
  t('admin orgs lists workspaces', adminOrgs.status === 200 && (adminOrgs.json?.orgs || []).length > 0, String(adminOrgs.json?.orgs?.length));
  const billedRow = (adminOrgs.json?.orgs || [])[0] || {};
  t('org rows carry billed/collected', typeof billedRow.billed === 'number' && typeof billedRow.collected === 'number', `${billedRow.billed}/${billedRow.collected}`);
  const firstOrgId = String(adminOrgs.json?.orgs?.[0]?.id || '');
  const orgDetail = await owner.req('GET', `/api/admin/orgs/${firstOrgId}`);
  t(
    'admin org detail loads members (joined_at fix)',
    orgDetail.status === 200 && Array.isArray(orgDetail.json?.members) && orgDetail.json.members.length > 0,
    `${orgDetail.status} members=${orgDetail.json?.members?.length}`,
  );
  const adminUsers = await owner.req('GET', '/api/admin/users');
  t('admin users lists accounts', adminUsers.status === 200 && (adminUsers.json?.users || []).length > 0, String(adminUsers.json?.users?.length));
  const adminReLogin = await new Client().req('POST', '/api/auth/login', { email: 'owner@demo.com', password: 'demo123' });
  t('login response flags superadmin', adminReLogin.json?.superadmin === true, String(adminReLogin.json?.superadmin));
  await page(owner, '/admin/billing', 'Platform · Billing');
  await page(owner, '/admin/team', 'Platform team');
  const staffAdmin = await staff.req('GET', '/api/admin/overview');
  t('non-superadmin blocked from admin API (403)', staffAdmin.status === 403, String(staffAdmin.status));

  // ===== admin tenant provisioning + membership lifecycle =====
  t(
    'overview includes revenue periods and 12-month trend',
    typeof adminOverview.json?.revenue?.monthBilled === 'number' &&
      typeof adminOverview.json?.revenue?.yearBilled === 'number' &&
      Array.isArray(adminOverview.json?.monthlyTrend) &&
      adminOverview.json.monthlyTrend.length === 12,
    JSON.stringify(adminOverview.json?.revenue || {}).slice(0, 120),
  );
  const createdTenant = await owner.req('POST', '/api/admin/orgs', {
    name: `Admin Provisioned ${uniq()}`, ownerEmail: 'owner@demo.com', plan: 'PLUS', trialDays: 30,
  });
  t('platform admin creates a tenant', createdTenant.status === 201 && !!createdTenant.json?.orgId, `${createdTenant.status} ${createdTenant.text.slice(0, 120)}`);
  const tenantId = String(createdTenant.json?.orgId || '');
  const createdMember = await owner.req('POST', `/api/admin/orgs/${tenantId}`, {
    email: `${uniq()}@example.com`, name: 'Admin Provisioned Member', role: 'STAFF',
  });
  t(
    'platform admin creates user and adds tenant membership',
    createdMember.status === 201 && createdMember.json?.accountCreated === true &&
      typeof createdMember.json?.temporaryPassword === 'string' && createdMember.json.temporaryPassword.length >= 8,
    `${createdMember.status} ${createdMember.text.slice(0, 120)}`,
  );
  const memberLogin = await new Client().req('POST', '/api/auth/login', {
    email: createdMember.json?.user?.email,
    password: createdMember.json?.temporaryPassword,
  });
  t('new tenant member can sign in with generated temporary password', memberLogin.status === 200, String(memberLogin.status));
  const memberId = String(createdMember.json?.user?.id || '');
  const memberRole = await owner.req('PATCH', `/api/admin/orgs/${tenantId}`, {
    memberAction: 'role', userId: memberId, role: 'MANAGER',
  });
  t('platform admin changes tenant member role', memberRole.status === 200 && memberRole.json?.role === 'MANAGER', String(memberRole.status));
  const tenantDetailAfterRole = await owner.req('GET', `/api/admin/orgs/${tenantId}`);
  const changedMember = (tenantDetailAfterRole.json?.members || []).find((m: any) => m.id === memberId);
  t('tenant detail reflects updated member role', changedMember?.role === 'MANAGER' && changedMember?.status === 'ACTIVE');
  const removeMember = await owner.req('PATCH', `/api/admin/orgs/${tenantId}`, {
    memberAction: 'remove', userId: memberId,
  });
  t('platform admin revokes tenant membership without deleting account', removeMember.status === 200);
  const tenantDetailAfterRemove = await owner.req('GET', `/api/admin/orgs/${tenantId}`);
  const revokedMember = (tenantDetailAfterRemove.json?.members || []).find((m: any) => m.id === memberId);
  t('revoked member remains in audit-friendly history', revokedMember?.status === 'REVOKED');
  const readdedMember = await owner.req('POST', `/api/admin/orgs/${tenantId}`, {
    email: createdMember.json?.user?.email, role: 'STAFF',
  });
  t('platform admin can restore a revoked tenant membership', readdedMember.status === 201 && readdedMember.json?.accountCreated === false);

  const freshOwnerEmail = `${uniq()}@example.com`;
  const tenantWithNewOwner = await owner.req('POST', '/api/admin/orgs', {
    name: `New Owner Tenant ${uniq()}`, ownerEmail: freshOwnerEmail, ownerName: 'Platform Provisioned Owner', plan: 'GO', trialDays: 14,
  });
  t(
    'platform admin creates tenant and a brand-new owner account together',
    tenantWithNewOwner.status === 201 && tenantWithNewOwner.json?.accountCreated === true &&
      typeof tenantWithNewOwner.json?.temporaryPassword === 'string' && tenantWithNewOwner.json.temporaryPassword.length >= 8,
    `${tenantWithNewOwner.status} ${tenantWithNewOwner.text.slice(0, 120)}`,
  );
  const freshOwnerLogin = await new Client().req('POST', '/api/auth/login', {
    email: freshOwnerEmail, password: tenantWithNewOwner.json?.temporaryPassword,
  });
  t('new tenant owner can sign in with generated temporary password', freshOwnerLogin.status === 200, String(freshOwnerLogin.status));
  const newOwnerDetail = await owner.req('GET', `/api/admin/orgs/${tenantWithNewOwner.json?.orgId}`);
  t(
    'new tenant is linked to the provisioned OWNER account',
    newOwnerDetail.status === 200 && newOwnerDetail.json?.members?.some((m: any) => m.email === freshOwnerEmail && m.role === 'OWNER'),
    String(newOwnerDetail.status),
  );
  const staffTenantAdd = await staff.req('POST', `/api/admin/orgs/${tenantId}`, {
    email: 'x@example.com', role: 'STAFF',
  });
  t('non-platform user cannot add tenant members', staffTenantAdd.status === 403, String(staffTenantAdd.status));

  // ===== signup →1-month trial → onboarding → suspend lifecycle =====
  const shortPw = await new Client().req('POST', '/api/auth/register', {
    name: 'Short PW',
    email: `${uniq()}@example.com`,
    password: 'short1',
    orgName: 'Short PW Org',
  });
  t('short password rejected (422)', shortPw.status === 422, String(shortPw.status));

  const bfEmail = `brute-${Date.now().toString(36)}@example.com`;
  let bfStatus = 0;
  for (let i = 0; i < 6; i++) {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: new URL(BASE).origin,
      },
      body: JSON.stringify({ email: bfEmail, password: 'wrong-password-1' }),
    });
    bfStatus = r.status;
  }
  t('login brute force blocked (429)', bfStatus === 429, String(bfStatus));

  const regEmail = `${uniq()}@example.com`;
  const reg = new Client();
  const regR = await reg.req('POST', '/api/auth/register', {
    name: 'Trial Co',
    email: regEmail,
    password: 'test1234',
    orgName: 'Trial Co Pvt',
    stateCode: '27',
  });
  t('register creates workspace', regR.status === 201 && !!regR.json?.orgId, String(regR.status));
  const regSettings = await reg.req('GET', '/api/settings');
  const trialEnd = regSettings.json?.org?.trial_ends_at;
  const daysLeft = trialEnd ? (new Date(trialEnd).getTime() - Date.now()) / 86400000 : -1;
  t('new signup gets ~30-day free trial', daysLeft > 29 && daysLeft <= 30.1, `${daysLeft.toFixed(2)}d`);
  await page(reg, '/onboarding', 'Welcome to BFO');

  const orgId = regR.json?.orgId;
  const sus = await owner.req('PATCH', `/api/admin/orgs/${orgId}`, { status: 'SUSPENDED' });
  t('admin can suspend workspace', sus.status === 200 && sus.json?.status === 'SUSPENDED', String(sus.status));
  const blockedWrite = await reg.req('POST', '/api/expenses', { spent_date: '2026-12-01', category_code: '5900', amount: 10 });
  t('suspended workspace writes blocked (403)', blockedWrite.status === 403, String(blockedWrite.status));
  const allowedRead = await reg.req('GET', '/api/invoices');
  t('suspended workspace reads allowed (200)', allowedRead.status === 200, String(allowedRead.status));
  const rea = await owner.req('PATCH', `/api/admin/orgs/${orgId}`, { status: 'ACTIVE' });
  t('admin can reactivate workspace', rea.status === 200 && rea.json?.status === 'ACTIVE', String(rea.status));

  const expTrial = await owner.req('PATCH', `/api/admin/orgs/${orgId}`, { trialDays: -1 });
  t('admin can expire a trial', expTrial.status === 200, String(expTrial.status));
  const overviewAfterExpire = await owner.req('GET', '/api/admin/overview');
  t(
    'admin overview counts expired trials',
    overviewAfterExpire.status === 200 && (overviewAfterExpire.json?.trials?.expired ?? 0) >= 1,
    String(overviewAfterExpire.json?.trials?.expired),
  );
  const expiredWrite = await reg.req('POST', '/api/expenses', { spent_date: '2026-12-01', category_code: '5900', amount: 10 });
  t('expired trial blocks writes (402)', expiredWrite.status === 402 && expiredWrite.json?.code === 'TRIAL_EXPIRED', `${expiredWrite.status} ${expiredWrite.json?.code || ''}`);
  const clearTrial = await owner.req('PATCH', `/api/admin/orgs/${orgId}`, { clearTrial: true });
  t('admin can clear trial limit', clearTrial.status === 200, String(clearTrial.status));

  const usersList = await owner.req('GET', '/api/admin/users');
  const freshUser = (usersList.json?.users || []).find((u: any) => u.email === regEmail);
  const suspUser = await owner.req('PATCH', `/api/admin/users/${freshUser?.id}`, { status: 'SUSPENDED' });
  t('admin can suspend user', suspUser.status === 200 && suspUser.json?.status === 'SUSPENDED', String(suspUser.status));
  const relogin = new Client();
  const reloginR = await relogin.req('POST', '/api/auth/login', { email: regEmail, password: 'test1234' });
  t('suspended user cannot log in (403)', reloginR.status === 403, String(reloginR.status));
  await owner.req('PATCH', `/api/admin/users/${freshUser?.id}`, { status: 'ACTIVE' });

  // ===== platform team (internal access tiers) =====
  const teamList = await owner.req('GET', '/api/admin/platform-team');
  t(
    'platform team lists founder as ADMIN',
    teamList.status === 200 &&
      teamList.json?.myRole === 'ADMIN' &&
      (teamList.json?.team || []).some((m: any) => m.email === 'owner@demo.com' && m.role === 'ADMIN'),
    `${teamList.status} n=${teamList.json?.team?.length}`,
  );
  const grantSup = await owner.req('PATCH', '/api/admin/platform-team', { userId: freshUser?.id, role: 'SUPPORT' });
  t('grant SUPPORT access', grantSup.status === 200 && grantSup.json?.role === 'SUPPORT', String(grantSup.status));
  const supClient = new Client();
  const supLogin = await supClient.req('POST', '/api/auth/login', { email: regEmail, password: 'test1234' });
  t('SUPPORT login flagged for /admin', supLogin.status === 200 && supLogin.json?.superadmin === true, String(supLogin.status));
  const supRead = await supClient.req('GET', '/api/admin/overview');
  t('SUPPORT can read platform overview', supRead.status === 200, String(supRead.status));
  const supWrite = await supClient.req('PATCH', `/api/admin/orgs/${orgId}`, { status: 'SUSPENDED' });
  t('SUPPORT cannot suspend workspaces (403)', supWrite.status === 403, String(supWrite.status));
  const revoke = await owner.req('PATCH', '/api/admin/platform-team', { userId: freshUser?.id, role: 'REVOKE' });
  t('revoke platform access', revoke.status === 200 && revoke.json?.role === null, String(revoke.status));
  const afterRevoke = await supClient.req('GET', '/api/admin/overview');
  t('revoked user loses platform access (403)', afterRevoke.status === 403, String(afterRevoke.status));
  const selfDemote = await owner.req('PATCH', '/api/admin/platform-team', { userId: me.json?.user?.id, role: 'REVOKE' });
  t('founder cannot demote self (422)', selfDemote.status === 422, String(selfDemote.status));

  // ===== landing page (unauthenticated, production-clean) =====
  const anon = new Client();
  const landing = await anon.req('GET', '/');
  t(
    'landing shows trial + pricing, no synthetic content',
    landing.status === 200 &&
      landing.text.includes('1-month free trial') &&
      landing.text.includes('₹349') &&
      !landing.text.includes('Hackathon') &&
      !landing.text.includes('owner@demo.com'),
    `status ${landing.status}`,
  );

  // ===== session lifecycle =====
  await owner.req('POST', '/api/auth/logout');
  const after = await owner.req('GET', '/api/auth/me');
  t('logout invalidates session', after.status === 401 || after.status === 403, String(after.status));

  // ===== summary =====
  console.log(`\n===== RESULTS: ${passed} passed, ${failed} failed =====`);
  if (failed) {
    for (const f of failures) console.log(`  ✗ ${f}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('SMOKE CRASHED:', e);
  process.exit(1);
});
