-- Prevent future role memberships from being inherited by the BFO runtime role.
-- bfo_app remains NOLOGIN until a runtime credential is provisioned securely.
ALTER ROLE bfo_app NOINHERIT;
