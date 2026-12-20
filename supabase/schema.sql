-- ============================================================
-- Business Finance OS — Database Schema (PostgreSQL / Supabase)
-- Ported from db/schema.sql (SQLite) + every addCol() migration in
-- src/lib/db.ts, so a fresh Supabase project matches the app's
-- live SQLite schema exactly.
-- Applied via the Supabase connector (see docs/SUPABASE.md).
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  type          TEXT NOT NULL DEFAULT 'BUSINESS', -- BUSINESS | PROFESSIONAL
  title         TEXT,
  created_at    TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  legal_name     TEXT,
  gstin          TEXT,
  pan            TEXT,
  address        TEXT,
  state_code     TEXT NOT NULL DEFAULT '27',
  state_name     TEXT NOT NULL DEFAULT 'Maharashtra',
  email          TEXT,
  phone          TEXT,
  website        TEXT,
  bank_name      TEXT,
  bank_account   TEXT,
  bank_ifsc      TEXT,
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  fy_start_month INTEGER NOT NULL DEFAULT 4, -- Indian FY starts April
  currency       TEXT NOT NULL DEFAULT 'INR',
  created_at     TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS memberships (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role       TEXT NOT NULL, -- OWNER | MANAGER | STAFF | ACCOUNTANT
  status     TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  UNIQUE (user_id, org_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL,
  user_id    TEXT,
  user_name  TEXT,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  TEXT,
  details    TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_logs(org_id, created_at DESC);

-- ---------- Parties ----------
CREATE TABLE IF NOT EXISTS customers (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  gstin      TEXT,
  pan        TEXT,
  state_code TEXT NOT NULL DEFAULT '27',
  state_name TEXT NOT NULL DEFAULT 'Maharashtra',
  address    TEXT,
  email      TEXT,
  phone      TEXT,
  contact    TEXT,
  credit_days INTEGER NOT NULL DEFAULT 30,
  opening_balance NUMERIC NOT NULL DEFAULT 0,
  notes      TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_customers_org ON customers(org_id);

CREATE TABLE IF NOT EXISTS suppliers (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  gstin      TEXT,
  pan        TEXT,
  state_code TEXT NOT NULL DEFAULT '27',
  state_name TEXT NOT NULL DEFAULT 'Maharashtra',
  address    TEXT,
  email      TEXT,
  phone      TEXT,
  contact    TEXT,
  credit_days INTEGER NOT NULL DEFAULT 30,
  opening_balance NUMERIC NOT NULL DEFAULT 0,
  notes      TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_suppliers_org ON suppliers(org_id);

-- ---------- Catalogue & Inventory ----------
CREATE TABLE IF NOT EXISTS products (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sku            TEXT NOT NULL,
  name           TEXT NOT NULL,
  description    TEXT,
  hsn_code       TEXT,
  unit           TEXT NOT NULL DEFAULT 'PCS',
  gst_rate       NUMERIC NOT NULL DEFAULT 18,
  sale_price     NUMERIC NOT NULL DEFAULT 0,
  purchase_price NUMERIC NOT NULL DEFAULT 0,
  opening_stock  NUMERIC NOT NULL DEFAULT 0,
  reorder_level  NUMERIC NOT NULL DEFAULT 0,
  image_url      TEXT,
  status         TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at     TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  UNIQUE (org_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_products_org ON products(org_id);

CREATE TABLE IF NOT EXISTS warehouses (
  id       TEXT PRIMARY KEY,
  org_id   TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  location TEXT,
  is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventory_levels (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id    TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id  TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  qty           NUMERIC NOT NULL DEFAULT 0,
  UNIQUE (product_id, warehouse_id)
);

CREATE TABLE IF NOT EXISTS stock_moves (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL,
  product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id TEXT REFERENCES warehouses(id) ON DELETE SET NULL,
  delta        NUMERIC NOT NULL,
  reason       TEXT NOT NULL, -- OPENING | PURCHASE | SALE | ADJUSTMENT | RETURN
  ref_type     TEXT,
  ref_id       TEXT,
  note         TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

-- ---------- Sales ----------
CREATE TABLE IF NOT EXISTS invoices (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number         TEXT NOT NULL,
  customer_id    TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name  TEXT NOT NULL, -- snapshot
  customer_gstin TEXT,
  issue_date     TEXT NOT NULL,
  due_date       TEXT,
  pos_state_code TEXT,
  pos_state_name TEXT,
  reverse_charge  INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT | SENT | PAID | CANCELLED
  subtotal       NUMERIC NOT NULL DEFAULT 0,
  discount_total NUMERIC NOT NULL DEFAULT 0,
  tax_total      NUMERIC NOT NULL DEFAULT 0,
  round_off      NUMERIC NOT NULL DEFAULT 0,
  total          NUMERIC NOT NULL DEFAULT 0,
  amount_paid    NUMERIC NOT NULL DEFAULT 0,
  notes          TEXT,
  terms          TEXT,
  created_by     TEXT,
  created_at     TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  updated_at     TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  UNIQUE (org_id, number)
);
CREATE INDEX IF NOT EXISTS idx_invoices_org ON invoices(org_id, issue_date DESC);

CREATE TABLE IF NOT EXISTS invoice_items (
  id          TEXT PRIMARY KEY,
  invoice_id  TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id  TEXT REFERENCES products(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  hsn_code    TEXT,
  unit        TEXT NOT NULL DEFAULT 'PCS',
  qty         NUMERIC NOT NULL,
  unit_price  NUMERIC NOT NULL,
  discount_pct NUMERIC NOT NULL DEFAULT 0,
  gst_rate    NUMERIC NOT NULL DEFAULT 0,
  line_net    NUMERIC NOT NULL DEFAULT 0,
  tax_amount  NUMERIC NOT NULL DEFAULT 0,
  line_total  NUMERIC NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  direction   TEXT NOT NULL, -- IN | OUT
  party_type  TEXT NOT NULL, -- CUSTOMER | SUPPLIER | OTHER
  party_id    TEXT,
  party_name  TEXT NOT NULL,
  invoice_id  TEXT REFERENCES invoices(id) ON DELETE SET NULL,
  purchase_id TEXT,
  amount      NUMERIC NOT NULL,
  mode        TEXT NOT NULL DEFAULT 'BANK', -- CASH | BANK | UPI | CHEQUE | CARD
  ref_no      TEXT,
  paid_date   TEXT NOT NULL,
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_payments_org ON payments(org_id, paid_date DESC);

-- ---------- Purchases ----------
CREATE TABLE IF NOT EXISTS purchases (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number          TEXT NOT NULL,
  supplier_id     TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
  supplier_name   TEXT NOT NULL,
  supplier_gstin  TEXT,
  invoice_date    TEXT NOT NULL,
  due_date        TEXT,
  status          TEXT NOT NULL DEFAULT 'RECEIVED', -- RECEIVED | PAID | CANCELLED
  source          TEXT NOT NULL DEFAULT 'MANUAL',  -- MANUAL | OCR
  ocr_confidence  NUMERIC,
  subtotal        NUMERIC NOT NULL DEFAULT 0,
  tax_total       NUMERIC NOT NULL DEFAULT 0,
  round_off       NUMERIC NOT NULL DEFAULT 0,
  total           NUMERIC NOT NULL DEFAULT 0,
  amount_paid     NUMERIC NOT NULL DEFAULT 0,
  notes           TEXT,
  raw_text        TEXT,
  created_by      TEXT,
  created_at      TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  UNIQUE (org_id, number)
);
CREATE INDEX IF NOT EXISTS idx_purchases_org ON purchases(org_id, invoice_date DESC);

CREATE TABLE IF NOT EXISTS purchase_items (
  id          TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id  TEXT REFERENCES products(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  hsn_code    TEXT,
  unit        TEXT NOT NULL DEFAULT 'PCS',
  qty         NUMERIC NOT NULL,
  unit_price  NUMERIC NOT NULL,
  gst_rate    NUMERIC NOT NULL DEFAULT 0,
  line_net    NUMERIC NOT NULL DEFAULT 0,
  tax_amount  NUMERIC NOT NULL DEFAULT 0,
  line_total  NUMERIC NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0
);

-- ---------- Accounting (double entry) ----------
CREATE TABLE IF NOT EXISTS accounts (
  id        TEXT PRIMARY KEY,
  org_id    TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code      TEXT NOT NULL,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL, -- ASSET | LIABILITY | EQUITY | INCOME | EXPENSE
  subtype   TEXT NOT NULL DEFAULT 'OTHER',
  is_system INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entry_date TEXT NOT NULL,
  memo       TEXT NOT NULL,
  ref_type   TEXT, -- INVOICE | PAYMENT | PURCHASE | MANUAL | REVERSAL
  ref_id     TEXT,
  posted_by  TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_journal_org ON journal_entries(org_id, entry_date DESC);

CREATE TABLE IF NOT EXISTS journal_lines (
  id         TEXT PRIMARY KEY,
  entry_id   TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  debit      NUMERIC NOT NULL DEFAULT 0,
  credit     NUMERIC NOT NULL DEFAULT 0,
  party_type TEXT,
  party_id   TEXT
);
CREATE INDEX IF NOT EXISTS idx_jlines_entry ON journal_lines(entry_id);

-- ---------- GST ----------
CREATE TABLE IF NOT EXISTS gstr2b_records (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period         TEXT NOT NULL, -- YYYY-MM
  supplier_gstin TEXT NOT NULL,
  supplier_name  TEXT,
  invoice_no     TEXT NOT NULL,
  invoice_date   TEXT NOT NULL,
  taxable_value  NUMERIC NOT NULL,
  cgst           NUMERIC NOT NULL DEFAULT 0,
  sgst           NUMERIC NOT NULL DEFAULT 0,
  igst           NUMERIC NOT NULL DEFAULT 0,
  total_tax      NUMERIC NOT NULL DEFAULT 0,
  source         TEXT NOT NULL DEFAULT 'GSTR2B'
);

CREATE TABLE IF NOT EXISTS gst_filings (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period     TEXT NOT NULL, -- YYYY-MM
  kind       TEXT NOT NULL, -- GSTR1 | GSTR3B
  status     TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT | READY | FILED
  summary    TEXT, -- JSON snapshot
  filed_at   TEXT,
  filed_by   TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  UNIQUE (org_id, period, kind)
);

-- ---------- Professional Services Console ----------
CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT,
  kind         TEXT NOT NULL DEFAULT 'OTHER', -- GST_FILING | ITC_RECON | BOOKKEEPING | COMPLIANCE | ADVISORY | OTHER
  priority     TEXT NOT NULL DEFAULT 'MEDIUM', -- LOW | MEDIUM | HIGH | URGENT
  status       TEXT NOT NULL DEFAULT 'OPEN',   -- OPEN | IN_PROGRESS | BLOCKED | DONE
  due_date     TEXT,
  client_contact TEXT,
  assigned_to  TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  updated_at   TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_org ON tasks(org_id, status);

-- ============ Expenses (business spend → double-entry) ============
CREATE TABLE IF NOT EXISTS expenses (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  spent_date       TEXT NOT NULL,
  category_code    TEXT NOT NULL,          -- chart-of-accounts code 5100..5900
  category_name    TEXT NOT NULL,
  amount           NUMERIC NOT NULL,
  mode             TEXT NOT NULL DEFAULT 'CASH',  -- CASH | BANK | UPI
  payee            TEXT,
  note             TEXT,
  journal_entry_id TEXT,
  status           TEXT NOT NULL DEFAULT 'POSTED', -- POSTED | REVERSED
  created_by       TEXT,
  created_at       TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_org ON expenses(org_id, spent_date DESC);

-- ============ In-app notifications ============
CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id     TEXT,                    -- NULL = every member of the org
  type        TEXT NOT NULL,           -- PAYMENT_RECEIVED | LOW_STOCK | OVERDUE | GST_DUE | SYSTEM
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  link        TEXT,
  dedupe_key  TEXT,                    -- e.g. overdue:2026-12-07 — one per org per key
  read_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_org ON notifications(org_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(org_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- ============ Usage counters for plan entitlements ============
CREATE TABLE IF NOT EXISTS ocr_usage (
  org_id TEXT NOT NULL,
  period TEXT NOT NULL,                -- YYYY-MM
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, period)
);

CREATE TABLE IF NOT EXISTS counters (
  org_id TEXT NOT NULL,
  kind   TEXT NOT NULL, -- INVOICE | PURCHASE | JOURNAL
  value  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, kind)
);

-- ============ Columns added by app migrations (addCol) ============
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'PLUS';
ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_mode TEXT;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS supplier_invoice_no TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS receipt_theme TEXT NOT NULL DEFAULT 'classic';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS receipt_config TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS trial_ends_at TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS onboarded_at TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS industry TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_superadmin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';

-- ---------------------------------------------------------------------------
-- Money/quantity columns: REAL (float4) loses precision on large sums.
-- NUMERIC is exact. Idempotent: converting an already-NUMERIC column is a no-op.
-- ---------------------------------------------------------------------------
ALTER TABLE customers ALTER COLUMN opening_balance TYPE NUMERIC USING opening_balance::NUMERIC;
ALTER TABLE suppliers ALTER COLUMN opening_balance TYPE NUMERIC USING opening_balance::NUMERIC;
ALTER TABLE products ALTER COLUMN gst_rate TYPE NUMERIC USING gst_rate::NUMERIC;
ALTER TABLE products ALTER COLUMN sale_price TYPE NUMERIC USING sale_price::NUMERIC;
ALTER TABLE products ALTER COLUMN purchase_price TYPE NUMERIC USING purchase_price::NUMERIC;
ALTER TABLE products ALTER COLUMN opening_stock TYPE NUMERIC USING opening_stock::NUMERIC;
ALTER TABLE products ALTER COLUMN reorder_level TYPE NUMERIC USING reorder_level::NUMERIC;
ALTER TABLE inventory_levels ALTER COLUMN qty TYPE NUMERIC USING qty::NUMERIC;
ALTER TABLE stock_moves ALTER COLUMN delta TYPE NUMERIC USING delta::NUMERIC;
ALTER TABLE invoices ALTER COLUMN subtotal TYPE NUMERIC USING subtotal::NUMERIC;
ALTER TABLE invoices ALTER COLUMN discount_total TYPE NUMERIC USING discount_total::NUMERIC;
ALTER TABLE invoices ALTER COLUMN tax_total TYPE NUMERIC USING tax_total::NUMERIC;
ALTER TABLE invoices ALTER COLUMN round_off TYPE NUMERIC USING round_off::NUMERIC;
ALTER TABLE invoices ALTER COLUMN total TYPE NUMERIC USING total::NUMERIC;
ALTER TABLE invoices ALTER COLUMN amount_paid TYPE NUMERIC USING amount_paid::NUMERIC;
ALTER TABLE invoice_items ALTER COLUMN qty TYPE NUMERIC USING qty::NUMERIC;
ALTER TABLE invoice_items ALTER COLUMN unit_price TYPE NUMERIC USING unit_price::NUMERIC;
ALTER TABLE invoice_items ALTER COLUMN discount_pct TYPE NUMERIC USING discount_pct::NUMERIC;
ALTER TABLE invoice_items ALTER COLUMN gst_rate TYPE NUMERIC USING gst_rate::NUMERIC;
ALTER TABLE invoice_items ALTER COLUMN line_net TYPE NUMERIC USING line_net::NUMERIC;
ALTER TABLE invoice_items ALTER COLUMN tax_amount TYPE NUMERIC USING tax_amount::NUMERIC;
ALTER TABLE invoice_items ALTER COLUMN line_total TYPE NUMERIC USING line_total::NUMERIC;
ALTER TABLE payments ALTER COLUMN amount TYPE NUMERIC USING amount::NUMERIC;
ALTER TABLE purchases ALTER COLUMN ocr_confidence TYPE NUMERIC USING ocr_confidence::NUMERIC;
ALTER TABLE purchases ALTER COLUMN subtotal TYPE NUMERIC USING subtotal::NUMERIC;
ALTER TABLE purchases ALTER COLUMN tax_total TYPE NUMERIC USING tax_total::NUMERIC;
ALTER TABLE purchases ALTER COLUMN round_off TYPE NUMERIC USING round_off::NUMERIC;
ALTER TABLE purchases ALTER COLUMN total TYPE NUMERIC USING total::NUMERIC;
ALTER TABLE purchases ALTER COLUMN amount_paid TYPE NUMERIC USING amount_paid::NUMERIC;
ALTER TABLE purchase_items ALTER COLUMN qty TYPE NUMERIC USING qty::NUMERIC;
ALTER TABLE purchase_items ALTER COLUMN unit_price TYPE NUMERIC USING unit_price::NUMERIC;
ALTER TABLE purchase_items ALTER COLUMN gst_rate TYPE NUMERIC USING gst_rate::NUMERIC;
ALTER TABLE purchase_items ALTER COLUMN line_net TYPE NUMERIC USING line_net::NUMERIC;
ALTER TABLE purchase_items ALTER COLUMN tax_amount TYPE NUMERIC USING tax_amount::NUMERIC;
ALTER TABLE purchase_items ALTER COLUMN line_total TYPE NUMERIC USING line_total::NUMERIC;
ALTER TABLE journal_lines ALTER COLUMN debit TYPE NUMERIC USING debit::NUMERIC;
ALTER TABLE journal_lines ALTER COLUMN credit TYPE NUMERIC USING credit::NUMERIC;
ALTER TABLE gstr2b_records ALTER COLUMN taxable_value TYPE NUMERIC USING taxable_value::NUMERIC;
ALTER TABLE gstr2b_records ALTER COLUMN cgst TYPE NUMERIC USING cgst::NUMERIC;
ALTER TABLE gstr2b_records ALTER COLUMN sgst TYPE NUMERIC USING sgst::NUMERIC;
ALTER TABLE gstr2b_records ALTER COLUMN igst TYPE NUMERIC USING igst::NUMERIC;
ALTER TABLE gstr2b_records ALTER COLUMN total_tax TYPE NUMERIC USING total_tax::NUMERIC;
ALTER TABLE expenses ALTER COLUMN amount TYPE NUMERIC USING amount::NUMERIC;

-- ── Platform (internal team) access tiers ────────────────────────────────
-- NULL = no platform access. ADMIN = full, SUPPORT = read-only across
-- workspaces, BILLING = plan/trial management. The is_superadmin flag and
-- BFO_SUPERADMIN_EMAILS env remain the founder-level ADMIN switch.
ALTER TABLE users ADD COLUMN IF NOT EXISTS platform_role TEXT;
