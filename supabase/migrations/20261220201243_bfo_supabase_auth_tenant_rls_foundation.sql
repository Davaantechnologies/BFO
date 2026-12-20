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
