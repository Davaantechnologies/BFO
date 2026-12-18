/**
 * Unified org search — BM25 ranking over an in-process corpus.
 *
 * Docs are built per request from the tenant's rows plus a static page/feature
 * index. Tokens are field-weighted by repetition (title ×3, subtitle ×2,
 * identifiers ×2) which approximates BM25F without a persistent index. Exact
 * identifier matches (barcode, SKU, invoice number, GSTIN) get large boosts so
 * scanner-style queries jump to the top.
 *
 * Reference: Robertson & Zaragoza, "The Probabilistic Relevance Framework:
 * BM25 and Beyond" (k1 = 1.2, b = 0.75).
 */
import { db } from './db';

export interface SearchDoc {
  type: 'page' | 'product' | 'invoice' | 'customer' | 'supplier' | 'purchase';
  id: string;
  title: string;
  subtitle: string;
  href: string;
  /** Exact-match identifiers (barcode/sku/number/gstin) checked case-insensitively. */
  identifiers: string[];
  /** Field-weighted token multiset. */
  tokens: string[];
}

export interface SearchResult {
  type: SearchDoc['type'];
  id: string;
  title: string;
  subtitle: string;
  href: string;
  score: number;
}

const PAGE_INDEX: Array<{ title: string; href: string; keywords: string }> = [
  { title: 'Dashboard', href: '/dashboard', keywords: 'home overview kpi stats revenue' },
  { title: 'POS Billing', href: '/pos', keywords: 'point of sale bill scan barcode checkout cash register new sale' },
  { title: 'Invoices', href: '/invoices', keywords: 'bills sales gst invoice list' },
  { title: 'New invoice', href: '/invoices/new', keywords: 'create bill sale b2b b2c' },
  { title: 'Purchases', href: '/purchases', keywords: 'supplier bills buying purchase list' },
  { title: 'New purchase', href: '/purchases/new', keywords: 'record supplier bill buy' },
  { title: 'OCR capture', href: '/purchases/ocr', keywords: 'scan upload photo invoice extract ai vision' },
  { title: 'Products', href: '/products', keywords: 'catalogue items sku barcode stock' },
  { title: 'New product', href: '/products/new', keywords: 'add item create product' },
  { title: 'Inventory', href: '/inventory', keywords: 'stock warehouse levels adjustment reorder' },
  { title: 'Customers', href: '/customers', keywords: 'parties buyers clients receivable' },
  { title: 'Suppliers', href: '/suppliers', keywords: 'vendors distributors payable' },
  { title: 'Accounting', href: '/accounting', keywords: 'journal ledger trial balance pnl profit loss balance sheet' },
  { title: 'GST & Compliance', href: '/gst', keywords: 'gstr1 gstr3b itc filing tax return' },
  { title: 'Expenses', href: '/expenses', keywords: 'spend cost bills payments out' },
  { title: 'AI Insights', href: '/insights', keywords: 'signals analytics intelligence' },
  { title: 'AI Assistant', href: '/assistant', keywords: 'chat ask books question' },
  { title: 'Invoice design', href: '/invoice-design', keywords: 'receipt template theme bill design customize' },
  { title: 'Team & Audit', href: '/team', keywords: 'members roles permissions audit log' },
  { title: 'Workspace settings', href: '/settings', keywords: 'organisation profile gstin bank logo plan' },
  { title: 'Professional console', href: '/console', keywords: 'accountant clients ca practice' },
];

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 2 || /\d/.test(t));
}

async function rowDocs(orgId: string): Promise<SearchDoc[]>{
  const out: SearchDoc[] = [];

  for (const p of PAGE_INDEX) {
    out.push({
      type: 'page',
      id: p.href,
      title: p.title,
      subtitle: 'Go to page',
      href: p.href,
      identifiers: [],
      tokens: [...tokenize(p.title), ...tokenize(p.title), ...tokenize(p.title), ...tokenize(p.keywords), ...tokenize(p.keywords)],
    });
  }

  const products = (await db
    .prepare(
      `SELECT p.id, p.name, p.sku, p.barcode, p.hsn_code, p.status,
               COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
        FROM products p WHERE p.org_id = ? LIMIT 800`,
    )
    .all(orgId)) as Array<Record<string, string | null>>;
  for (const p of products) {
    out.push({
      type: 'product',
      id: String(p.id),
      title: String(p.name),
      subtitle: `Product · ${p.sku}${p.barcode ? ` · ${p.barcode}` : ''} · ${
        Number(p.stock) > 0 ? `${p.stock} in stock` : 'out of stock'
      }${p.status && p.status !== 'ACTIVE' ? ' · inactive' : ''}`,
      href: `/products/${p.id}`,
      identifiers: [p.sku, p.barcode].filter(Boolean).map((x) => String(x)),
      tokens: [
        ...tokenize(String(p.name)), ...tokenize(String(p.name)), ...tokenize(String(p.name)),
        ...tokenize(String(p.sku || '')), ...tokenize(String(p.sku || '')),
        ...tokenize(String(p.barcode || '')), ...tokenize(String(p.barcode || '')),
        ...tokenize(String(p.hsn_code || '')),
      ],
    });
  }

  const invoices = (await db
    .prepare(
      `SELECT id, number, customer_name, total FROM invoices WHERE org_id = ? ORDER BY issue_date DESC LIMIT 400`,
    )
    .all(orgId)) as Array<Record<string, any>>;
  for (const i of invoices) {
    out.push({
      type: 'invoice',
      id: String(i.id),
      title: String(i.number),
      subtitle: `Invoice · ${i.customer_name} · ₹${Number(i.total).toLocaleString('en-IN')}`,
      href: `/invoices/${i.id}`,
      identifiers: [String(i.number)],
      tokens: [
        ...tokenize(String(i.number)), ...tokenize(String(i.number)), ...tokenize(String(i.number)),
        ...tokenize(String(i.customer_name)), ...tokenize(String(i.customer_name)),
      ],
    });
  }

  const customers = (await db
    .prepare(`SELECT id, name, gstin, phone FROM customers WHERE org_id = ? LIMIT 400`)
    .all(orgId)) as Array<Record<string, string | null>>;
  for (const c of customers) {
    out.push({
      type: 'customer',
      id: String(c.id),
      title: String(c.name),
      subtitle: `Customer${c.gstin ? ` · ${c.gstin}` : ''}${c.phone ? ` · ${c.phone}` : ''}`,
      href: `/customers/${c.id}`,
      identifiers: [c.gstin, c.phone].filter(Boolean).map((x) => String(x)),
      tokens: [
        ...tokenize(String(c.name)), ...tokenize(String(c.name)), ...tokenize(String(c.name)),
        ...tokenize(String(c.gstin || '')), ...tokenize(String(c.phone || '')),
      ],
    });
  }

  const suppliers = (await db
    .prepare(`SELECT id, name, gstin, phone FROM suppliers WHERE org_id = ? LIMIT 400`)
    .all(orgId)) as Array<Record<string, string | null>>;
  for (const s of suppliers) {
    out.push({
      type: 'supplier',
      id: String(s.id),
      title: String(s.name),
      subtitle: `Supplier${s.gstin ? ` · ${s.gstin}` : ''}`,
      href: `/suppliers/${s.id}`,
      identifiers: [s.gstin, s.phone].filter(Boolean).map((x) => String(x)),
      tokens: [
        ...tokenize(String(s.name)), ...tokenize(String(s.name)), ...tokenize(String(s.name)),
        ...tokenize(String(s.gstin || '')),
      ],
    });
  }

  const purchases = (await db
    .prepare(
      `SELECT id, number, supplier_name, supplier_invoice_no FROM purchases WHERE org_id = ? ORDER BY invoice_date DESC LIMIT 300`,
    )
    .all(orgId)) as Array<Record<string, string | null>>;
  for (const p of purchases) {
    out.push({
      type: 'purchase',
      id: String(p.id),
      title: String(p.number),
      subtitle: `Purchase · ${p.supplier_name || ''}`,
      href: `/purchases/${p.id}`,
      identifiers: [p.number, p.supplier_invoice_no].filter(Boolean).map((x) => String(x)),
      tokens: [
        ...tokenize(String(p.number)), ...tokenize(String(p.number)),
        ...tokenize(String(p.supplier_name || '')), ...tokenize(String(p.supplier_name || '')),
        ...tokenize(String(p.supplier_invoice_no || '')),
      ],
    });
  }

  return out;
}

/** BM25 (k1=1.2, b=0.75) + identifier/prefix boosts. */
export async function searchOrg(orgId: string, rawQuery: string, limit = 14): Promise<SearchResult[]> {
  const query = rawQuery.trim().slice(0, 120);
  const docs = (await rowDocs(orgId));
  if (!query) {
    // Empty query → quick page actions
    return docs
      .filter((d) => d.type === 'page')
      .slice(0, 8)
      .map((d) => ({ type: d.type, id: d.id, title: d.title, subtitle: d.subtitle, href: d.href, score: 0 }));
  }

  const qTokens = tokenize(query);
  const qSet = new Set(qTokens);
  if (!qSet.size) return [];

  const k1 = 1.2;
  const b = 0.75;
  const N = docs.length;
  const docLens = docs.map((d) => d.tokens.length);
  const avgdl = docLens.reduce((s, n) => s + n, 0) / Math.max(1, N);

  // document frequency per query term
  const df = new Map<string, number>();
  for (const term of qSet) {
    let n = 0;
    for (const d of docs) if (d.tokens.includes(term)) n++;
    df.set(term, n);
  }

  const lowerQ = query.toLowerCase();
  const results: SearchResult[] = [];
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i];
    const tfMap = new Map<string, number>();
    for (const t of d.tokens) tfMap.set(t, (tfMap.get(t) || 0) + 1);

    let score = 0;
    for (const term of qSet) {
      const tf = tfMap.get(term) || 0;
      if (!tf) continue;
      const n = df.get(term) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const dl = docLens[i] || 1;
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / avgdl)));
    }
    if (score <= 0) {
      // prefix / substring fallback for partial typing (e.g. "inv" → invoices)
      const t = d.title.toLowerCase();
      if (t.startsWith(lowerQ) || t.includes(lowerQ)) score = 0.4;
      else continue;
    }

    // Identifier exact boosts (barcode scanner behaviour)
    const idfExact = d.identifiers.some((x) => x.toLowerCase() === lowerQ);
    if (idfExact) score += 12;
    // All query tokens present in title
    const titleTokens = new Set(tokenize(d.title));
    if (qTokens.every((t) => titleTokens.has(t))) score += 1.5;
    else if (d.title.toLowerCase().startsWith(lowerQ)) score += 0.8;

    results.push({
      type: d.type,
      id: d.id,
      title: d.title,
      subtitle: d.subtitle,
      href: d.href,
      score: Math.round(score * 1000) / 1000,
    });
  }

  results.sort((x, y) => y.score - x.score);
  return results.slice(0, limit);
}
