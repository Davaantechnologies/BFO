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


-- Standalone PostgreSQL test compatibility. On Supabase these managed Auth
-- objects already exist and are left untouched.
DO $$ BEGIN
  IF to_regnamespace('auth') IS NULL THEN CREATE SCHEMA auth; END IF;
  IF to_regclass('auth.users') IS NULL THEN
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    EXECUTE $create$
      CREATE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE
      AS 'SELECT NULLIF(current_setting(''request.jwt.claim.sub'', true), '''')::uuid'
    $create$;
  END IF;
END $$;

-- Runtime role and public Data API lockdown. Provision LOGIN/password only in the secret manager.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='bfo_app') THEN CREATE ROLE bfo_app NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; END IF;
END $$;
ALTER ROLE bfo_app NOINHERIT;
GRANT USAGE ON SCHEMA public TO bfo_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO bfo_app;
REVOKE ALL ON SCHEMA public FROM anon,authenticated,service_role,PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon,authenticated,service_role;


-- Supabase Auth identity and tenant-aware database policies (mirrors migrations).

-- Ensure all BFO public application tables use RLS before policy creation.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gstr2b_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gst_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocr_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.counters ENABLE ROW LEVEL SECURITY;
-- Force RLS for table owners as defense in depth. Roles with BYPASSRLS
-- remain privileged and must never be used by the application runtime.
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_levels FORCE ROW LEVEL SECURITY;
ALTER TABLE public.stock_moves FORCE ROW LEVEL SECURITY;
ALTER TABLE public.invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.purchases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gstr2b_records FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gst_filings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.expenses FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ocr_usage FORCE ROW LEVEL SECURITY;
ALTER TABLE public.counters FORCE ROW LEVEL SECURITY;
-- BFO Supabase Auth identity mapping and tenant-aware RLS foundation.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS auth_user_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_auth_user_id_fkey' AND conrelid='public.users'::regclass) THEN
    ALTER TABLE public.users ADD CONSTRAINT users_auth_user_id_fkey
      FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS users_auth_user_id_unique ON public.users(auth_user_id) WHERE auth_user_id IS NOT NULL;

ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS created_by_user_id text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='organizations_created_by_user_id_fkey' AND conrelid='public.organizations'::regclass) THEN
    ALTER TABLE public.organizations ADD CONSTRAINT organizations_created_by_user_id_fkey
      FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $$;
UPDATE public.organizations o
SET created_by_user_id=x.user_id
FROM (
  SELECT org_id,min(user_id) AS user_id
  FROM public.memberships WHERE status='ACTIVE' AND role='OWNER'
  GROUP BY org_id HAVING count(*)=1
) x
WHERE o.id=x.org_id AND o.created_by_user_id IS NULL;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO bfo_app;

CREATE OR REPLACE FUNCTION private.bfo_current_user_id()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT u.id FROM public.users u
  WHERE u.auth_user_id=(SELECT auth.uid()) AND u.status='ACTIVE' LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private.bfo_is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.users u
    WHERE u.auth_user_id=(SELECT auth.uid()) AND u.status='ACTIVE'
      AND (u.is_superadmin=1 OR u.platform_role='ADMIN')
  )
$$;

CREATE OR REPLACE FUNCTION private.bfo_is_member(p_org_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.memberships m
    WHERE m.org_id=p_org_id AND m.user_id=private.bfo_current_user_id()
      AND m.status='ACTIVE'
  )
$$;

CREATE OR REPLACE FUNCTION private.bfo_has_org_role(p_org_id text,p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.memberships m
    WHERE m.org_id=p_org_id AND m.user_id=private.bfo_current_user_id()
      AND m.status='ACTIVE' AND m.role=ANY(p_roles)
  )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.bfo_current_user_id() TO bfo_app;
GRANT EXECUTE ON FUNCTION private.bfo_is_platform_admin() TO bfo_app;
GRANT EXECUTE ON FUNCTION private.bfo_is_member(text) TO bfo_app;
GRANT EXECUTE ON FUNCTION private.bfo_has_org_role(text,text[]) TO bfo_app;

-- Users: no self-granted platform roles; a user can only see/update their own profile.
DROP POLICY IF EXISTS bfo_users_select ON public.users;
CREATE POLICY bfo_users_select ON public.users FOR SELECT TO bfo_app
  USING (id=private.bfo_current_user_id() OR private.bfo_is_platform_admin());
DROP POLICY IF EXISTS bfo_users_insert ON public.users;
CREATE POLICY bfo_users_insert ON public.users FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin() OR (
    auth_user_id=(SELECT auth.uid()) AND COALESCE(is_superadmin,0)=0 AND platform_role IS NULL
  ));
DROP POLICY IF EXISTS bfo_users_update ON public.users;
CREATE POLICY bfo_users_update ON public.users FOR UPDATE TO bfo_app
  USING (id=private.bfo_current_user_id() OR private.bfo_is_platform_admin())
  WITH CHECK (private.bfo_is_platform_admin() OR (
    id=private.bfo_current_user_id() AND auth_user_id=(SELECT auth.uid())
    AND COALESCE(is_superadmin,0)=0 AND platform_role IS NULL
  ));
DROP POLICY IF EXISTS bfo_users_delete ON public.users;
CREATE POLICY bfo_users_delete ON public.users FOR DELETE TO bfo_app
  USING (private.bfo_is_platform_admin());

-- Organisations: first-time workspace creation is attributed to the signed-in user.
DROP POLICY IF EXISTS bfo_organizations_select ON public.organizations;
CREATE POLICY bfo_organizations_select ON public.organizations FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin() OR private.bfo_is_member(id));
DROP POLICY IF EXISTS bfo_organizations_insert ON public.organizations;
CREATE POLICY bfo_organizations_insert ON public.organizations FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin() OR created_by_user_id=private.bfo_current_user_id());
DROP POLICY IF EXISTS bfo_organizations_update ON public.organizations;
CREATE POLICY bfo_organizations_update ON public.organizations FOR UPDATE TO bfo_app
  USING (private.bfo_is_platform_admin() OR private.bfo_has_org_role(id,ARRAY['OWNER']::text[]))
  WITH CHECK (private.bfo_is_platform_admin() OR private.bfo_has_org_role(id,ARRAY['OWNER']::text[]));
DROP POLICY IF EXISTS bfo_organizations_delete ON public.organizations;
CREATE POLICY bfo_organizations_delete ON public.organizations FOR DELETE TO bfo_app
  USING (private.bfo_is_platform_admin());

-- Memberships: users can read themselves; owners/managers can read the team.
DROP POLICY IF EXISTS bfo_memberships_select ON public.memberships;
CREATE POLICY bfo_memberships_select ON public.memberships FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin() OR user_id=private.bfo_current_user_id()
    OR private.bfo_has_org_role(org_id,ARRAY['OWNER','MANAGER']::text[]));
DROP POLICY IF EXISTS bfo_memberships_insert ON public.memberships;
CREATE POLICY bfo_memberships_insert ON public.memberships FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin()
    OR (user_id=private.bfo_current_user_id() AND role='OWNER'
      AND EXISTS(SELECT 1 FROM public.organizations o
        WHERE o.id=org_id AND o.created_by_user_id=private.bfo_current_user_id()))
    OR (user_id<>private.bfo_current_user_id() AND role<>'OWNER'
      AND private.bfo_has_org_role(org_id,ARRAY['OWNER','MANAGER']::text[])));
DROP POLICY IF EXISTS bfo_memberships_update ON public.memberships;
CREATE POLICY bfo_memberships_update ON public.memberships FOR UPDATE TO bfo_app
  USING (private.bfo_is_platform_admin() OR (user_id<>private.bfo_current_user_id()
    AND private.bfo_has_org_role(org_id,ARRAY['OWNER','MANAGER']::text[])))
  WITH CHECK (private.bfo_is_platform_admin() OR (user_id<>private.bfo_current_user_id()
    AND (private.bfo_has_org_role(org_id,ARRAY['OWNER']::text[])
      OR (role<>'OWNER' AND private.bfo_has_org_role(org_id,ARRAY['MANAGER']::text[])))));
DROP POLICY IF EXISTS bfo_memberships_delete ON public.memberships;
CREATE POLICY bfo_memberships_delete ON public.memberships FOR DELETE TO bfo_app
  USING (private.bfo_is_platform_admin() OR (user_id<>private.bfo_current_user_id()
    AND private.bfo_has_org_role(org_id,ARRAY['OWNER','MANAGER']::text[])));

-- Direct organisation-owned tables. Write roles are deliberately table-specific.
DO $$
DECLARE r record; roles_literal text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('customers',ARRAY['OWNER','MANAGER']::text[]),
    ('suppliers',ARRAY['OWNER','MANAGER']::text[]),
    ('products',ARRAY['OWNER','MANAGER']::text[]),
    ('warehouses',ARRAY['OWNER','MANAGER']::text[]),
    ('inventory_levels',ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('stock_moves',ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('invoices',ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('payments',ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('purchases',ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('accounts',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[]),
    ('journal_entries',ARRAY['OWNER','MANAGER','STAFF','ACCOUNTANT']::text[]),
    ('gstr2b_records',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[]),
    ('gst_filings',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[]),
    ('tasks',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[]),
    ('expenses',ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('ocr_usage',ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('counters',ARRAY['OWNER','MANAGER','STAFF']::text[])
  ) AS t(table_name,roles)
  LOOP
    roles_literal := quote_literal(r.roles::text);
    EXECUTE format('DROP POLICY IF EXISTS bfo_%s_select ON public.%I',r.table_name,r.table_name);
    EXECUTE format('CREATE POLICY bfo_%s_select ON public.%I FOR SELECT TO bfo_app USING (private.bfo_is_platform_admin() OR private.bfo_is_member(org_id))',r.table_name,r.table_name);
    EXECUTE format('DROP POLICY IF EXISTS bfo_%s_insert ON public.%I',r.table_name,r.table_name);
    EXECUTE format('CREATE POLICY bfo_%s_insert ON public.%I FOR INSERT TO bfo_app WITH CHECK (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,%s::text[]))',r.table_name,r.table_name,roles_literal);
    EXECUTE format('DROP POLICY IF EXISTS bfo_%s_update ON public.%I',r.table_name,r.table_name);
    EXECUTE format('CREATE POLICY bfo_%s_update ON public.%I FOR UPDATE TO bfo_app USING (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,%s::text[])) WITH CHECK (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,%s::text[]))',r.table_name,r.table_name,roles_literal,roles_literal);
    EXECUTE format('DROP POLICY IF EXISTS bfo_%s_delete ON public.%I',r.table_name,r.table_name);
    EXECUTE format('CREATE POLICY bfo_%s_delete ON public.%I FOR DELETE TO bfo_app USING (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,ARRAY[''OWNER'',''MANAGER'']::text[]))',r.table_name,r.table_name);
  END LOOP;
END $$;

-- Append-only audit data.
DROP POLICY IF EXISTS bfo_audit_logs_select ON public.audit_logs;
CREATE POLICY bfo_audit_logs_select ON public.audit_logs FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin() OR private.bfo_is_member(org_id));
DROP POLICY IF EXISTS bfo_audit_logs_insert ON public.audit_logs;
CREATE POLICY bfo_audit_logs_insert ON public.audit_logs FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin() OR private.bfo_is_member(org_id));

-- Personal notification rows are visible only to their recipient.
DROP POLICY IF EXISTS bfo_notifications_select ON public.notifications;
CREATE POLICY bfo_notifications_select ON public.notifications FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin() OR (private.bfo_is_member(org_id)
    AND (user_id IS NULL OR user_id=private.bfo_current_user_id())));
DROP POLICY IF EXISTS bfo_notifications_insert ON public.notifications;
CREATE POLICY bfo_notifications_insert ON public.notifications FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin() OR private.bfo_is_member(org_id));
DROP POLICY IF EXISTS bfo_notifications_update ON public.notifications;
CREATE POLICY bfo_notifications_update ON public.notifications FOR UPDATE TO bfo_app
  USING (private.bfo_is_platform_admin() OR (user_id=private.bfo_current_user_id() AND private.bfo_is_member(org_id)))
  WITH CHECK (private.bfo_is_platform_admin() OR (user_id=private.bfo_current_user_id() AND private.bfo_is_member(org_id)));

-- Invoice line items inherit access from their invoice; referenced products must match the same tenant.
DROP POLICY IF EXISTS bfo_invoice_items_select ON public.invoice_items;
CREATE POLICY bfo_invoice_items_select ON public.invoice_items FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.invoices i
    WHERE i.id=invoice_id AND private.bfo_is_member(i.org_id)));
DROP POLICY IF EXISTS bfo_invoice_items_insert ON public.invoice_items;
CREATE POLICY bfo_invoice_items_insert ON public.invoice_items FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.invoices i
    WHERE i.id=invoice_id AND private.bfo_has_org_role(i.org_id,ARRAY['OWNER','MANAGER','STAFF']::text[])
      AND (product_id IS NULL OR EXISTS(SELECT 1 FROM public.products p WHERE p.id=product_id AND p.org_id=i.org_id))));
DROP POLICY IF EXISTS bfo_invoice_items_update ON public.invoice_items;
CREATE POLICY bfo_invoice_items_update ON public.invoice_items FOR UPDATE TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.invoices i
    WHERE i.id=invoice_id AND private.bfo_has_org_role(i.org_id,ARRAY['OWNER','MANAGER','STAFF']::text[])))
  WITH CHECK (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.invoices i
    WHERE i.id=invoice_id AND private.bfo_has_org_role(i.org_id,ARRAY['OWNER','MANAGER','STAFF']::text[])
      AND (product_id IS NULL OR EXISTS(SELECT 1 FROM public.products p WHERE p.id=product_id AND p.org_id=i.org_id))));
DROP POLICY IF EXISTS bfo_invoice_items_delete ON public.invoice_items;
CREATE POLICY bfo_invoice_items_delete ON public.invoice_items FOR DELETE TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.invoices i
    WHERE i.id=invoice_id AND private.bfo_has_org_role(i.org_id,ARRAY['OWNER','MANAGER']::text[])));

-- Purchase line items inherit access from their purchase and same-tenant product.
DROP POLICY IF EXISTS bfo_purchase_items_select ON public.purchase_items;
CREATE POLICY bfo_purchase_items_select ON public.purchase_items FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.purchases p
    WHERE p.id=purchase_id AND private.bfo_is_member(p.org_id)));
DROP POLICY IF EXISTS bfo_purchase_items_insert ON public.purchase_items;
CREATE POLICY bfo_purchase_items_insert ON public.purchase_items FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.purchases p
    WHERE p.id=purchase_id AND private.bfo_has_org_role(p.org_id,ARRAY['OWNER','MANAGER','STAFF']::text[])
      AND (product_id IS NULL OR EXISTS(SELECT 1 FROM public.products pr WHERE pr.id=product_id AND pr.org_id=p.org_id))));
DROP POLICY IF EXISTS bfo_purchase_items_update ON public.purchase_items;
CREATE POLICY bfo_purchase_items_update ON public.purchase_items FOR UPDATE TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.purchases p
    WHERE p.id=purchase_id AND private.bfo_has_org_role(p.org_id,ARRAY['OWNER','MANAGER','STAFF']::text[])))
  WITH CHECK (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.purchases p
    WHERE p.id=purchase_id AND private.bfo_has_org_role(p.org_id,ARRAY['OWNER','MANAGER','STAFF']::text[])
      AND (product_id IS NULL OR EXISTS(SELECT 1 FROM public.products pr WHERE pr.id=product_id AND pr.org_id=p.org_id))));
DROP POLICY IF EXISTS bfo_purchase_items_delete ON public.purchase_items;
CREATE POLICY bfo_purchase_items_delete ON public.purchase_items FOR DELETE TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.purchases p
    WHERE p.id=purchase_id AND private.bfo_has_org_role(p.org_id,ARRAY['OWNER','MANAGER']::text[])));

-- Journal lines inherit organisation from the journal entry and must reference a same-tenant account.
DROP POLICY IF EXISTS bfo_journal_lines_select ON public.journal_lines;
CREATE POLICY bfo_journal_lines_select ON public.journal_lines FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.journal_entries e
    WHERE e.id=entry_id AND private.bfo_is_member(e.org_id)));
DROP POLICY IF EXISTS bfo_journal_lines_insert ON public.journal_lines;
CREATE POLICY bfo_journal_lines_insert ON public.journal_lines FOR INSERT TO bfo_app
  WITH CHECK (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.journal_entries e
    JOIN public.accounts a ON a.id=account_id AND a.org_id=e.org_id
    WHERE e.id=entry_id AND private.bfo_has_org_role(e.org_id,ARRAY['OWNER','MANAGER','STAFF','ACCOUNTANT']::text[])));
DROP POLICY IF EXISTS bfo_journal_lines_update ON public.journal_lines;
CREATE POLICY bfo_journal_lines_update ON public.journal_lines FOR UPDATE TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.journal_entries e
    WHERE e.id=entry_id AND private.bfo_has_org_role(e.org_id,ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[])))
  WITH CHECK (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.journal_entries e
    JOIN public.accounts a ON a.id=account_id AND a.org_id=e.org_id
    WHERE e.id=entry_id AND private.bfo_has_org_role(e.org_id,ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[])));
DROP POLICY IF EXISTS bfo_journal_lines_delete ON public.journal_lines;
CREATE POLICY bfo_journal_lines_delete ON public.journal_lines FOR DELETE TO bfo_app
  USING (private.bfo_is_platform_admin() OR EXISTS(SELECT 1 FROM public.journal_entries e
    WHERE e.id=entry_id AND private.bfo_has_org_role(e.org_id,ARRAY['OWNER','MANAGER']::text[])));


-- The legacy BFO token-session table is unavailable to the runtime role.
-- Keep it RLS-enabled and explicitly deny every operation while Auth cutover proceeds.
DROP POLICY IF EXISTS bfo_sessions_deny_all ON public.sessions;
CREATE POLICY bfo_sessions_deny_all ON public.sessions
  FOR ALL TO bfo_app USING (false) WITH CHECK (false);


-- One-time founder bootstrap. Only the verified, email-confirmed founder can claim
-- the first and only platform ADMIN identity. Function is private and not PUBLIC-executable.
CREATE OR REPLACE FUNCTION private.bfo_bootstrap_founder(p_name text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
  v_auth_id uuid := (SELECT auth.uid());
  v_email text;
  v_confirmed timestamptz;
  v_existing_id text;
  v_name text := NULLIF(btrim(p_name),'');
BEGIN
  IF v_auth_id IS NULL THEN RAISE EXCEPTION 'A verified Supabase Auth identity is required'; END IF;
  SELECT lower(u.email),u.email_confirmed_at INTO v_email,v_confirmed
  FROM auth.users u WHERE u.id=v_auth_id;
  IF v_email IS DISTINCT FROM 'shriramdawange.dev@gmail.com' OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'Founder email verification failed';
  END IF;
  SELECT id INTO v_existing_id FROM public.users WHERE auth_user_id=v_auth_id LIMIT 1;
  IF v_existing_id IS NOT NULL THEN RETURN v_existing_id; END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE is_superadmin=1 OR platform_role='ADMIN') THEN
    RAISE EXCEPTION 'Founder bootstrap has already been completed';
  END IF;
  SELECT id INTO v_existing_id FROM public.users
  WHERE lower(email)='shriramdawange.dev@gmail.com' AND auth_user_id IS NULL LIMIT 1;
  IF v_existing_id IS NOT NULL THEN
    UPDATE public.users SET auth_user_id=v_auth_id,is_superadmin=1,platform_role='ADMIN',
      status='ACTIVE',name=COALESCE(v_name,name) WHERE id=v_existing_id;
    RETURN v_existing_id;
  END IF;
  INSERT INTO public.users(id,name,email,password_hash,type,title,is_superadmin,status,platform_role,auth_user_id)
  VALUES('usr_'||replace(v_auth_id::text,'-',''),COALESCE(v_name,'Founder'),
    'Shriramdawange.dev@gmail.com','supabase-auth-managed','BUSINESS','Founder',1,'ACTIVE','ADMIN',v_auth_id)
  RETURNING id INTO v_existing_id;
  RETURN v_existing_id;
END;
$$;
REVOKE ALL ON FUNCTION private.bfo_bootstrap_founder(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.bfo_bootstrap_founder(text) TO bfo_app;



-- Align tenant RLS with application permissions and make founder bootstrap idempotent.
CREATE OR REPLACE FUNCTION private.bfo_current_auth_email()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT lower(u.email) FROM auth.users u
  WHERE u.id=(SELECT auth.uid()) LIMIT 1
$$;
REVOKE ALL ON FUNCTION private.bfo_current_auth_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.bfo_current_auth_email() TO bfo_app;

DROP POLICY IF EXISTS bfo_users_update ON public.users;
CREATE POLICY bfo_users_update ON public.users FOR UPDATE TO bfo_app
  USING (id=private.bfo_current_user_id() OR private.bfo_is_platform_admin())
  WITH CHECK (private.bfo_is_platform_admin() OR (
    id=private.bfo_current_user_id() AND auth_user_id=(SELECT auth.uid())
    AND lower(email)=private.bfo_current_auth_email() AND status='ACTIVE'
    AND COALESCE(is_superadmin,0)=0 AND platform_role IS NULL
  ));

ALTER TABLE public.memberships DROP CONSTRAINT IF EXISTS memberships_role_valid;
ALTER TABLE public.memberships ADD CONSTRAINT memberships_role_valid
  CHECK (role=ANY(ARRAY['OWNER','MANAGER','STAFF','ACCOUNTANT']::text[]));

DROP POLICY IF EXISTS bfo_memberships_insert ON public.memberships;
CREATE POLICY bfo_memberships_insert ON public.memberships FOR INSERT TO bfo_app
  WITH CHECK (
    private.bfo_is_platform_admin()
    OR (user_id=private.bfo_current_user_id() AND role='OWNER'
      AND EXISTS(SELECT 1 FROM public.organizations o
        WHERE o.id=org_id AND o.created_by_user_id=private.bfo_current_user_id()))
    OR (user_id<>private.bfo_current_user_id()
      AND role=ANY(ARRAY['MANAGER','STAFF','ACCOUNTANT']::text[])
      AND private.bfo_has_org_role(org_id,ARRAY['OWNER','MANAGER']::text[]))
  );

DROP POLICY IF EXISTS bfo_memberships_delete ON public.memberships;
CREATE POLICY bfo_memberships_delete ON public.memberships FOR DELETE TO bfo_app
  USING (
    private.bfo_is_platform_admin()
    OR (user_id<>private.bfo_current_user_id()
      AND (private.bfo_has_org_role(org_id,ARRAY['OWNER']::text[])
        OR (role<>'OWNER' AND private.bfo_has_org_role(org_id,ARRAY['MANAGER']::text[]))))
  );

DO $$
DECLARE r record; write_roles text; delete_roles text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('customers',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('suppliers',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('products',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER','STAFF']::text[]),
    ('warehouses',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('inventory_levels',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('stock_moves',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('invoices',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER']::text[]),
    ('payments',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('purchases',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('accounts',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[],ARRAY['OWNER']::text[]),
    ('journal_entries',ARRAY['OWNER','MANAGER','STAFF','ACCOUNTANT']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('gstr2b_records',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('gst_filings',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('tasks',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('expenses',ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('ocr_usage',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER']::text[]),
    ('counters',ARRAY['OWNER','MANAGER','STAFF']::text[],ARRAY['OWNER','MANAGER']::text[])
  ) AS t(table_name,write_roles,delete_roles)
  LOOP
    write_roles:=quote_literal(r.write_roles::text);
    delete_roles:=quote_literal(r.delete_roles::text);
    EXECUTE format('DROP POLICY IF EXISTS bfo_%s_insert ON public.%I',r.table_name,r.table_name);
    EXECUTE format('CREATE POLICY bfo_%s_insert ON public.%I FOR INSERT TO bfo_app WITH CHECK (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,%s::text[]))',r.table_name,r.table_name,write_roles);
    EXECUTE format('DROP POLICY IF EXISTS bfo_%s_update ON public.%I',r.table_name,r.table_name);
    EXECUTE format('CREATE POLICY bfo_%s_update ON public.%I FOR UPDATE TO bfo_app USING (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,%s::text[])) WITH CHECK (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,%s::text[]))',r.table_name,r.table_name,write_roles,write_roles);
    EXECUTE format('DROP POLICY IF EXISTS bfo_%s_delete ON public.%I',r.table_name,r.table_name);
    EXECUTE format('CREATE POLICY bfo_%s_delete ON public.%I FOR DELETE TO bfo_app USING (private.bfo_is_platform_admin() OR private.bfo_has_org_role(org_id,%s::text[]))',r.table_name,r.table_name,delete_roles);
  END LOOP;
END $$;

DROP POLICY IF EXISTS bfo_audit_logs_select ON public.audit_logs;
CREATE POLICY bfo_audit_logs_select ON public.audit_logs FOR SELECT TO bfo_app
  USING (private.bfo_is_platform_admin()
    OR private.bfo_has_org_role(org_id,ARRAY['OWNER','MANAGER','ACCOUNTANT']::text[]));

CREATE OR REPLACE FUNCTION private.bfo_bootstrap_founder(p_name text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
  v_auth_id uuid := (SELECT auth.uid());
  v_email text;
  v_confirmed timestamptz;
  v_existing_id text;
  v_name text := NULLIF(btrim(p_name),'');
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bfo-founder-bootstrap'));
  IF v_auth_id IS NULL THEN RAISE EXCEPTION 'A verified Supabase Auth identity is required'; END IF;
  SELECT lower(u.email),u.email_confirmed_at INTO v_email,v_confirmed
  FROM auth.users u WHERE u.id=v_auth_id;
  IF v_email IS DISTINCT FROM 'shriramdawange.dev@gmail.com' OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'Founder email verification failed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.users u
    WHERE (u.is_superadmin=1 OR u.platform_role='ADMIN')
      AND lower(u.email) NOT IN ('shriramdawange.dev@gmail.com','owner@demo.com')
  ) THEN RAISE EXCEPTION 'A non-demo platform administrator already exists'; END IF;

  -- Retire only the known seeded demo admin. All business data is preserved.
  UPDATE public.users SET is_superadmin=0,platform_role=NULL
  WHERE lower(email)='owner@demo.com' AND (is_superadmin=1 OR platform_role='ADMIN');

  SELECT id INTO v_existing_id FROM public.users WHERE auth_user_id=v_auth_id LIMIT 1;
  IF v_existing_id IS NOT NULL THEN
    UPDATE public.users SET is_superadmin=1,platform_role='ADMIN',status='ACTIVE' WHERE id=v_existing_id;
    RETURN v_existing_id;
  END IF;

  SELECT id INTO v_existing_id FROM public.users
  WHERE lower(email)='shriramdawange.dev@gmail.com' AND auth_user_id IS NULL LIMIT 1;
  IF v_existing_id IS NOT NULL THEN
    UPDATE public.users SET auth_user_id=v_auth_id,is_superadmin=1,platform_role='ADMIN',
      status='ACTIVE',name=COALESCE(v_name,name) WHERE id=v_existing_id;
    RETURN v_existing_id;
  END IF;

  INSERT INTO public.users(id,name,email,password_hash,type,title,is_superadmin,status,platform_role,auth_user_id)
  VALUES('usr_'||replace(v_auth_id::text,'-',''),COALESCE(v_name,'Founder'),
    'Shriramdawange.dev@gmail.com','supabase-auth-managed','BUSINESS','Founder',1,'ACTIVE','ADMIN',v_auth_id)
  RETURNING id INTO v_existing_id;
  RETURN v_existing_id;
END;
$$;
REVOKE ALL ON FUNCTION private.bfo_bootstrap_founder(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.bfo_bootstrap_founder(text) TO bfo_app;

-- ============================================================================
-- CORE INTEGRITY V1 (audit Phase 1): stock consistency, atomic document
-- numbering, journal immutability + idempotency, same-tenant references.
-- Idempotent: safe to re-run on every release. Runs AFTER the role-matrix
-- policy blocks above so the journal mutation policies stay dropped.
-- ============================================================================

-- 1. One posted journal entry per (org, source ref): makes posting retries
--    race-safe and stops duplicate postings of the same business event.
CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_entries_ref
  ON journal_entries (org_id, ref_type, ref_id)
  WHERE ref_type IS NOT NULL AND ref_id IS NOT NULL;

-- 2. Journals are append-only for the runtime role. Drop the mutation policies
--    (generated by both role-matrix blocks above) and revoke the underlying
--    table privileges, so no application path can rewrite or erase posted
--    history — corrections must be reversing entries.
DROP POLICY IF EXISTS bfo_journal_entries_update ON journal_entries;
DROP POLICY IF EXISTS bfo_journal_entries_delete ON journal_entries;
DROP POLICY IF EXISTS bfo_journal_lines_update ON journal_lines;
DROP POLICY IF EXISTS bfo_journal_lines_delete ON journal_lines;
REVOKE UPDATE, DELETE ON journal_entries, journal_lines
  FROM bfo_app, anon, authenticated, service_role;

-- 3. Every journal entry must balance when its transaction commits. The
--    constraint trigger is deferred so multi-line inserts are validated once
--    at COMMIT (postJournal and every API writer run inside one transaction).
CREATE OR REPLACE FUNCTION private.bfo_journal_entry_balanced()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_debits numeric := 0;
  v_credits numeric := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE id = NEW.entry_id) THEN
    RETURN NULL; -- parent removed via CASCADE; nothing left to validate
  END IF;
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO v_debits, v_credits
    FROM journal_lines WHERE entry_id = NEW.entry_id;
  IF ROUND(v_debits, 2) <> ROUND(v_credits, 2) THEN
    RAISE EXCEPTION 'Journal entry % does not balance (Dr % vs Cr %)',
      NEW.entry_id, v_debits, v_credits
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_journal_lines_balanced ON journal_lines;
CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION private.bfo_journal_entry_balanced();

-- 4. Amounts are non-negative at the database edge as well. NOT VALID keeps
--    existing rows out of the rewrite while new/updated rows are enforced.
ALTER TABLE journal_lines DROP CONSTRAINT IF EXISTS chk_journal_lines_nonneg;
ALTER TABLE journal_lines ADD CONSTRAINT chk_journal_lines_nonneg
  CHECK (debit >= 0 AND credit >= 0) NOT VALID;

-- 5. Same-tenant references: stock levels and moves may only combine ids that
--    belong to the same organisation. NOT VALID skips existing rows and
--    checks every new write (cross-tenant writes now fail at the database).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_products_org_id') THEN
    ALTER TABLE products ADD CONSTRAINT uq_products_org_id UNIQUE (org_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_warehouses_org_id') THEN
    ALTER TABLE warehouses ADD CONSTRAINT uq_warehouses_org_id UNIQUE (org_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inventory_levels_org_product') THEN
    ALTER TABLE inventory_levels ADD CONSTRAINT fk_inventory_levels_org_product
      FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, id) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inventory_levels_org_warehouse') THEN
    ALTER TABLE inventory_levels ADD CONSTRAINT fk_inventory_levels_org_warehouse
      FOREIGN KEY (org_id, warehouse_id) REFERENCES warehouses (org_id, id) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_stock_moves_org') THEN
    ALTER TABLE stock_moves ADD CONSTRAINT fk_stock_moves_org
      FOREIGN KEY (org_id) REFERENCES organizations (id) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_stock_moves_org_product') THEN
    ALTER TABLE stock_moves ADD CONSTRAINT fk_stock_moves_org_product
      FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, id) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_stock_moves_org_warehouse') THEN
    ALTER TABLE stock_moves ADD CONSTRAINT fk_stock_moves_org_warehouse
      FOREIGN KEY (org_id, warehouse_id) REFERENCES warehouses (org_id, id) NOT VALID;
  END IF;
END $$;

-- ============================================================================
-- CORE INTEGRITY V1.1 (audit follow-up): complete journal-header enforcement
-- and automatic validation of the same-tenant foreign keys once data is clean.
-- Idempotent: safe to re-run on every release.
-- ============================================================================

-- 8. A journal header may never exist without its lines. The lines trigger
--    only fires on journal_lines inserts, so a direct header insert with zero
--    lines would bypass balance checking entirely. This deferred trigger
--    rejects header-only commits (≥ 2 lines AND totals equal to the paise —
--    the same rule the application enforces in postJournal/journal POST).
CREATE OR REPLACE FUNCTION private.bfo_journal_entry_complete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_count integer := 0;
  v_debits numeric := 0;
  v_credits numeric := 0;
BEGIN
  SELECT COUNT(*), COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO v_count, v_debits, v_credits
    FROM journal_lines WHERE entry_id = NEW.id;
  IF v_count < 2 THEN
    RAISE EXCEPTION 'Journal entry % must have at least two lines (has %)', NEW.id, v_count
      USING ERRCODE = 'check_violation';
  END IF;
  IF ROUND(v_debits, 2) <> ROUND(v_credits, 2) THEN
    RAISE EXCEPTION 'Journal entry % does not balance (Dr % vs Cr %)', NEW.id, v_debits, v_credits
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_journal_entries_complete ON journal_entries;
CREATE CONSTRAINT TRIGGER trg_journal_entries_complete
  AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION private.bfo_journal_entry_complete();

-- 9. Validate the same-tenant foreign keys as soon as the data proves clean.
--    Fresh installs (empty tables) validate immediately. Databases with legacy
--    cross-tenant rows keep NOT VALID and print a NOTICE; run
--    `npm run stock:audit` to list offenders, `npm run stock:audit -- --repair`
--    to realign rows whose product+warehouse already agree, then re-run the
--    migration to validate. Constraints are never dropped or recreated here.
DO $$
DECLARE
  bad bigint := 0;
  n bigint := 0;
  r record;
BEGIN
  SELECT COUNT(*) INTO n
  FROM inventory_levels l
  WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.id = l.product_id AND p.org_id = l.org_id)
     OR NOT EXISTS (SELECT 1 FROM warehouses w WHERE w.id = l.warehouse_id AND w.org_id = l.org_id);
  bad := bad + n;
  SELECT COUNT(*) INTO n
  FROM stock_moves m
  WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.id = m.product_id AND p.org_id = m.org_id)
     OR (m.warehouse_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM warehouses w WHERE w.id = m.warehouse_id AND w.org_id = m.org_id));
  bad := bad + n;

  IF bad = 0 THEN
    FOR r IN
      SELECT c.conname, c.conrelid::regclass AS tbl
      FROM pg_constraint c
      WHERE c.conname IN (
          'fk_inventory_levels_org_product', 'fk_inventory_levels_org_warehouse',
          'fk_stock_moves_org', 'fk_stock_moves_org_product', 'fk_stock_moves_org_warehouse')
        AND NOT c.convalidated
    LOOP
      EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', r.tbl, r.conname);
      RAISE NOTICE 'Core Integrity: validated %', r.conname;
    END LOOP;
  ELSE
    RAISE NOTICE 'Core Integrity: % cross-tenant stock row(s) found — same-tenant FKs stay NOT VALID; run npm run stock:audit', bad;
  END IF;
END $$;
