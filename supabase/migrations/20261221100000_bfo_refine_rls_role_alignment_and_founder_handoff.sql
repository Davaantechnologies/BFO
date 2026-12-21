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
