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
