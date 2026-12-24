-- Provision the verified founder as the permanent initial BFO platform administrator.
-- This runs during database migration, not during the founder's first login.
-- The Auth identity must already exist and have a confirmed exact founder email.

DO $$
DECLARE
  v_auth_id uuid;
  v_confirmed timestamptz;
  v_user_id text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bfo-founder-platform-admin'));

  SELECT id, email_confirmed_at
    INTO v_auth_id, v_confirmed
  FROM auth.users
  WHERE lower(email) = 'shriramdawange.dev@gmail.com'
  LIMIT 1;

  IF v_auth_id IS NULL OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'Cannot provision founder: the exact founder Supabase Auth identity must exist and have a confirmed email';
  END IF;

  SELECT id, auth_user_id
    INTO v_user_id, v_auth_id
  FROM public.users
  WHERE lower(email) = 'shriramdawange.dev@gmail.com'
  FOR UPDATE;

  -- If a BFO founder profile already exists, never silently take over a
  -- profile linked to a different Auth identity.
  IF v_user_id IS NOT NULL THEN
    IF (SELECT auth_user_id FROM public.users WHERE id = v_user_id)
       IS NOT NULL
       AND (SELECT auth_user_id FROM public.users WHERE id = v_user_id)
           IS DISTINCT FROM (
             SELECT id FROM auth.users
             WHERE lower(email) = 'shriramdawange.dev@gmail.com' LIMIT 1
           ) THEN
      RAISE EXCEPTION 'Founder BFO profile is already linked to a different Auth identity';
    END IF;

    UPDATE public.users
    SET auth_user_id = (
          SELECT id FROM auth.users
          WHERE lower(email) = 'shriramdawange.dev@gmail.com' LIMIT 1
        ),
        name = CASE WHEN btrim(name) = '' THEN 'Founder' ELSE name END,
        title = 'Founder',
        type = 'BUSINESS',
        is_superadmin = 1,
        platform_role = 'ADMIN',
        status = 'ACTIVE'
    WHERE id = v_user_id;
  ELSE
    INSERT INTO public.users (
      id, name, email, password_hash, type, title,
      is_superadmin, status, platform_role, auth_user_id
    )
    SELECT
      'usr_' || replace(a.id::text, '-', ''),
      'Founder',
      'shriramdawange.dev@gmail.com',
      'supabase-auth-managed',
      'BUSINESS',
      'Founder',
      1,
      'ACTIVE',
      'ADMIN',
      a.id
    FROM auth.users a
    WHERE lower(a.email) = 'shriramdawange.dev@gmail.com'
      AND a.email_confirmed_at IS NOT NULL;
  END IF;

  -- Retire the seeded demo superadmin flag. Do not delete the demo profile
  -- or any business data associated with it.
  UPDATE public.users
  SET is_superadmin = 0, platform_role = NULL
  WHERE lower(email) = 'owner@demo.com';
END;
$$;
