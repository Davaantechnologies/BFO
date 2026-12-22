-- Run only against a disposable Supabase staging project or as a transaction
-- on a controlled database-admin connection. All probe rows/roles are rolled back.
BEGIN;
CREATE ROLE bfo_app_rls_probe NOLOGIN;
GRANT bfo_app TO bfo_app_rls_probe;
GRANT bfo_app_rls_probe TO CURRENT_USER;

INSERT INTO auth.users (id) VALUES
 ('33333333-3333-4333-8333-333333333333'),
 ('44444444-4444-4444-8444-444444444444'),
 ('55555555-5555-4555-8555-555555555555');
INSERT INTO public.users (id,name,email,password_hash,type,is_superadmin,status,platform_role,auth_user_id)
VALUES
 ('rlsprobe_child_a','Child Probe A','rls-probe-child-a@invalid.local','not-a-login','BUSINESS',0,'ACTIVE',NULL,'33333333-3333-4333-8333-333333333333'),
 ('rlsprobe_child_b','Child Probe B','rls-probe-child-b@invalid.local','not-a-login','BUSINESS',0,'ACTIVE',NULL,'44444444-4444-4444-8444-444444444444'),
 ('rlsprobe_manager','Manager Probe','rls-probe-manager@invalid.local','not-a-login','BUSINESS',0,'ACTIVE',NULL,'55555555-5555-4555-8555-555555555555');
INSERT INTO public.organizations (id,name,state_code,state_name,created_by_user_id)
VALUES
 ('rlsprobe_child_org_a','Child Org A','27','Maharashtra','rlsprobe_child_a'),
 ('rlsprobe_child_org_b','Child Org B','27','Maharashtra','rlsprobe_child_b');
INSERT INTO public.memberships (id,user_id,org_id,role,status)
VALUES
 ('rlsprobe_child_mem_a','rlsprobe_child_a','rlsprobe_child_org_a','OWNER','ACTIVE'),
 ('rlsprobe_child_mem_b','rlsprobe_child_b','rlsprobe_child_org_b','OWNER','ACTIVE'),
 ('rlsprobe_manager_mem','rlsprobe_manager','rlsprobe_child_org_a','MANAGER','ACTIVE');
INSERT INTO public.customers (id,org_id,name)
VALUES ('rlsprobe_customer_a','rlsprobe_child_org_a','Tenant A'),
       ('rlsprobe_customer_b','rlsprobe_child_org_b','Tenant B');
INSERT INTO public.products (id,org_id,sku,name)
VALUES ('rlsprobe_product_a','rlsprobe_child_org_a','A-1','Tenant A Product'),
       ('rlsprobe_product_b','rlsprobe_child_org_b','B-1','Tenant B Product');
INSERT INTO public.invoices (id,org_id,number,customer_name,issue_date)
VALUES
 ('rlsprobe_inv_a','rlsprobe_child_org_a','RLS-A-1','A Customer','2026-12-21'),
 ('rlsprobe_inv_b','rlsprobe_child_org_b','RLS-B-1','B Customer','2026-12-21');
INSERT INTO public.invoice_items (id,invoice_id,description,qty,unit_price)
VALUES
 ('rlsprobe_item_a','rlsprobe_inv_a','A item',1,10),
 ('rlsprobe_item_b','rlsprobe_inv_b','B item',1,20);
INSERT INTO public.accounts (id,org_id,code,name,type)
VALUES
 ('rlsprobe_account_a','rlsprobe_child_org_a','1000','A Cash','ASSET'),
 ('rlsprobe_account_b','rlsprobe_child_org_b','1000','B Cash','ASSET');
INSERT INTO public.journal_entries (id,org_id,entry_date,memo)
VALUES
 ('rlsprobe_entry_a','rlsprobe_child_org_a','2026-12-21','A test'),
 ('rlsprobe_entry_b','rlsprobe_child_org_b','2026-12-21','B test');
INSERT INTO public.journal_lines (id,entry_id,account_id,debit,credit)
VALUES
 ('rlsprobe_line_a','rlsprobe_entry_a','rlsprobe_account_a',10,0),
 ('rlsprobe_line_b','rlsprobe_entry_b','rlsprobe_account_b',20,0);

SET LOCAL ROLE bfo_app_rls_probe;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
SELECT set_config('request.jwt.claims',
  '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","aud":"authenticated"}',true);

DO $$
DECLARE n integer; changed integer;
BEGIN
  SELECT count(*) INTO n FROM public.customers;
  IF n<>1 THEN RAISE EXCEPTION 'Tenant customer SELECT isolation failed'; END IF;
  SELECT count(*) INTO n FROM public.organizations;
  IF n<>1 THEN RAISE EXCEPTION 'Tenant organisation SELECT isolation failed'; END IF;
  SELECT count(*) INTO n FROM public.memberships;
  IF n<>2 THEN RAISE EXCEPTION 'Tenant membership SELECT isolation failed (expected owner + manager)'; END IF;
  SELECT count(*) INTO n FROM public.invoice_items;
  IF n<>1 THEN RAISE EXCEPTION 'Invoice child-row isolation failed'; END IF;
  SELECT count(*) INTO n FROM public.journal_lines;
  IF n<>1 THEN RAISE EXCEPTION 'Journal child-row isolation failed'; END IF;

  UPDATE public.customers SET name='tampered' WHERE id='rlsprobe_customer_b';
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed<>0 THEN RAISE EXCEPTION 'Cross-tenant customer UPDATE succeeded'; END IF;
  UPDATE public.invoice_items SET description='tampered' WHERE id='rlsprobe_item_b';
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed<>0 THEN RAISE EXCEPTION 'Cross-tenant invoice item UPDATE succeeded'; END IF;
  -- Journals are append-only for every application role (Core Integrity V1):
  -- UPDATE/DELETE are revoked outright, so even a cross-tenant attempt now
  -- fails with insufficient_privilege instead of a silent 0-row update.
  BEGIN
    UPDATE public.journal_lines SET debit=999 WHERE id='rlsprobe_line_b';
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed<>0 THEN RAISE EXCEPTION 'Cross-tenant journal line UPDATE succeeded'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    -- Same-tenant members must not rewrite posted history either — only
    -- reversing entries are allowed.
    UPDATE public.journal_lines SET debit=10 WHERE id='rlsprobe_line_a';
    RAISE EXCEPTION 'Same-tenant journal line UPDATE succeeded (journals must be append-only)';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.journal_entries WHERE id='rlsprobe_entry_a';
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed<>0 THEN RAISE EXCEPTION 'Journal entry DELETE succeeded (journals must be append-only)'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  DELETE FROM public.customers WHERE id='rlsprobe_customer_b';
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed<>0 THEN RAISE EXCEPTION 'Cross-tenant customer DELETE succeeded'; END IF;

  BEGIN
    INSERT INTO public.invoice_items(id,invoice_id,product_id,description,qty,unit_price)
    VALUES('rlsprobe_bad_product_item','rlsprobe_inv_a','rlsprobe_product_b','Wrong tenant product',1,1);
    RAISE EXCEPTION 'Cross-tenant product reference in invoice item succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.invoice_items SET invoice_id='rlsprobe_inv_b' WHERE id='rlsprobe_item_a';
    RAISE EXCEPTION 'Cross-tenant invoice reassignment succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.journal_lines SET account_id='rlsprobe_account_b' WHERE id='rlsprobe_line_a';
    RAISE EXCEPTION 'Cross-tenant journal account reassignment succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.customers(id,org_id,name)
    VALUES('rlsprobe_bad_customer','rlsprobe_child_org_b','Injected');
    RAISE EXCEPTION 'Cross-tenant customer INSERT succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.invoice_items(id,invoice_id,description,qty,unit_price)
    VALUES('rlsprobe_bad_item','rlsprobe_inv_b','Injected',1,1);
    RAISE EXCEPTION 'Cross-tenant invoice-item INSERT succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- A manager may manage ordinary team access but cannot promote themselves or
-- another member to OWNER, even if they can manage day-to-day membership.
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
SELECT set_config('request.jwt.claims',
  '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated","aud":"authenticated"}',true);
DO $$
DECLARE changed integer;
BEGIN
  UPDATE public.memberships SET role='OWNER' WHERE id='rlsprobe_manager_mem';
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed<>0 THEN RAISE EXCEPTION 'Manager promoted their own membership to OWNER'; END IF;

  BEGIN
    INSERT INTO public.memberships(id,user_id,org_id,role,status)
    VALUES('rlsprobe_escalate_owner','rlsprobe_child_b','rlsprobe_child_org_a','OWNER','ACTIVE');
    RAISE EXCEPTION 'Manager assigned OWNER to another user';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
ROLLBACK;
