# BFO Production Cutover Runbook

**Release status:** blocked until every required gate below has evidence.  
**Scope:** Supabase Auth, tenant RLS, runtime database role, backups and recovery.  
**Safety:** perform identity and credential operations in Supabase Dashboard / approved secret manager. Never put passwords, publishable/private API keys, database URIs or backup keys in Git, tickets or chat.

## 1. Current live baseline

- Supabase project: `bfo-production` (`bkpwjmkihciwzacxghyj`), Mumbai, PostgreSQL 17.
- Public application tables: 26; RLS enabled and forced on 26/26.
- Tenant RLS policies: 98 across all 26 tables, all targeted to `bfo_app`.
- Security Advisor: one WARN remains — Supabase leaked-password protection is disabled. Performance Advisor reports 17 unused-index INFO notices; Health Advisor reports no current lints.
- `bfo_app`: `LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`; its password is held only in Vercel's encrypted Production `DATABASE_URL`.
- Supabase Auth identities: 1 email-confirmed founder identity; linked BFO profiles: 0; active `platform_role='ADMIN'` profiles: 0.
- Existing BFO profiles: 5 (4 ACTIVE, 1 SUSPENDED). The legacy demo profile `owner@demo.com` still has `is_superadmin=1` but no Auth mapping; the founder bootstrap function is designed to retire this demo flag during the first verified founder login.
- One existing organisation has no active OWNER and requires an authorised ownership review; do not assign one based on guesswork.
- Supabase organisation currently uses the Free plan. Production backup and restore proof is not complete.

The old `sessions` table and legacy password hashes are retained as rollback/migration data. Production startup rejects the legacy custom-session provider. Do not drop the old data until all users have moved and the rollback window is closed.

## 2. Supabase Auth cutover

1. In Supabase Authentication settings, keep public sign-ups disabled, enable email confirmation, configure a trusted SMTP provider and set a short OTP lifetime.
2. Create/invite the founder identity from Authentication using the authorised founder email. Complete email confirmation before the first BFO login. The one-time founder bootstrap links that verified Supabase Auth UUID to the matching BFO profile and grants the initial platform ADMIN. Do not create an ADMIN by editing user metadata or by manually changing an email.
3. For every other existing BFO user, invite the user through a controlled Supabase Auth admin workflow. Match the confirmed Auth email to exactly one existing `public.users.email` row and set `public.users.auth_user_id` to the verified Auth UUID using an authorised database-owner operation. Verify each mapping is unique and the user has only the intended active organisation memberships.
4. Do not copy BFO `password_hash` values into Supabase Auth. Users must accept their invitation and set/reset their password through Supabase Auth.
5. Before enabling invitations for customers, configure MFA/AAL2 for platform administrators and test sign-in, sign-out, refresh-token rotation, email confirmation, suspended-user denial and account revocation.

Useful read-only reconciliation query:

```sql
SELECT id, email, status, auth_user_id
FROM public.users
ORDER BY lower(email);
```

For each user, verify there is exactly one Auth UUID mapping and no email mismatch. Do not run a bulk mapping based on unverified or guessed identities.

## 3. Runtime database role and secrets

The app must never connect as `postgres`, an owner role, or `service_role`.

1. Generate a long unique password in the approved password manager / secret manager.
2. Have a database administrator with sufficient role-alteration privileges enable login for `bfo_app` and set its password. Use the SQL template below only in the privileged database console; replace the placeholder locally and never commit the actual value:

   ```sql
   ALTER ROLE bfo_app WITH LOGIN PASSWORD '<GENERATE-AND-PASTE-SECRET-IN-PRIVILEGED-CONSOLE>';
   ```

3. Store the runtime connection URI in the hosting provider's encrypted server-side secret store. For Vercel/serverless, use Supabase **Shared Pooler — Transaction mode** (port `6543`) with the custom runtime role username in the `bfo_app.<PROJECT_REF>` format shown in the Supabase Connect panel. Do not use the direct database endpoint for short-lived serverless traffic. Use TLS (`sslmode=require` or stronger). Download the Supabase root CA from Database Settings → SSL Configuration and store its complete PEM contents in encrypted `PG_SSL_CA_CERT`.
4. For serverless deployments, start with `PG_POOL_MAX=1` (the code defaults to 5 if unset) and increase only after measuring connection use. The DB adapter uses unnamed `pg` queries and explicit transactions; it does not rely on session-level state, so transaction-mode pooling is compatible with its RLS claim context.
5. Set the server environment:
   - `BFO_AUTH_PROVIDER=supabase`
   - `BFO_DB_AUTO_MIGRATE=false`
   - `DATABASE_URL=<bfo_app TLS connection URI>`
   - `PG_SSL_REJECT_UNAUTHORIZED=true`
   - `PG_SSL_CA_CERT=<Supabase root CA PEM contents; encrypted secret>
   - `NEXT_PUBLIC_SUPABASE_URL=<project URL>`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key>`
   - `BFO_APP_ORIGIN=https://<exact production app origin>`
6. Keep migration-owner credentials in a separate migration-only environment, never in the web application runtime.
7. Deploy to staging and confirm `/api/ready` accepts the direct `bfo_app` connection. The readiness check requires `session_user=current_user=bfo_app`, `LOGIN`, `NOINHERIT`, `NOSUPERUSER` and `NOBYPASSRLS`.
8. Prove pool isolation with alternating requests from two tenants on the same small connection pool. A request without a verified Supabase Auth identity must see no tenant rows.

Keep `bfo_app` as the app's restricted login only while its password is held in Vercel's encrypted secret store. It must remain `NOINHERIT NOSUPERUSER NOBYPASSRLS`; never grant owner, service-role or RLS-bypass privileges.

### Liveness and readiness

- `GET /api/health` is a liveness probe only. It must not depend on PostgreSQL.
- `GET /api/ready` is the readiness probe. It checks a live PostgreSQL connection and confirms the restricted runtime role.
- Next.js instrumentation performs only static configuration checks (Supabase Auth provider, TLS mode, CA presence and `bfo_app` connection username). It must not open a network database connection during every serverless cold start; transient pooler outages must not prevent public/login pages from booting.
- A `503` from `/api/ready` means the application must not be considered ready to serve authenticated/business operations, even while `/api/health` remains `200`.

## 4. Security regression checks

Run these on every change and again against a staging Supabase project using the actual `bfo_app` runtime login:

```bash
npm ci
npm run typecheck
npm test
npm run build
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_tenant_isolation.sql
npm run smoke
```

The regression suite covers cross-tenant reads, inserts, updates, deletes, child-row ownership, same-tenant product/account references, and manager attempts to grant OWNER. The app RBAC suite covers role-level capabilities. The request-origin suite rejects originless writes in production and forwarded-header spoofing. CI also performs an isolated Postgres backup/restore round trip.

Before release, additionally test:
- User A cannot read, mutate, delete or infer User B's tenant records through guessed IDs.
- STAFF, MANAGER, OWNER and ACCOUNTANT have the intended API and database permissions.
- Managers cannot promote themselves or another user to OWNER.
- Revoked/suspended users and expired/replayed refresh tokens are rejected.
- No background worker fabricates a browser JWT subject; workers use explicitly scoped service identities.
- Authenticated JSON/API responses are not cacheable by browser/CDN intermediaries.
- Database connection-pool reuse never leaks a prior request's JWT claims.

## 5. Backup and restore plan

The current Supabase Free plan does not include automatic daily database backups. Supabase recommends regular CLI logical dumps and off-site copies for Free projects. The commands below follow the Supabase CLI backup workflow; the CLI runs a Supabase-aware `pg_dump` and excludes managed schemas such as `auth` and `storage`.

Run from a controlled backup host with the Supabase CLI, Docker, `psql` and an approved encrypted off-site destination configured:

```bash
set -euo pipefail
: "${SUPABASE_DB_URL:?Set database connection URI in secret store}"
: "${BACKUP_DIR:?Set secure backup directory}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$BACKUP_DIR/roles-$stamp.sql" --role-only
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$BACKUP_DIR/schema-$stamp.sql"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$BACKUP_DIR/data-$stamp.sql" --use-copy --data-only

# Encrypt the complete set before moving it off the backup host.
tar -C "$BACKUP_DIR" -czf "$BACKUP_DIR/bfo-$stamp.tar.gz" \
  "roles-$stamp.sql" "schema-$stamp.sql" "data-$stamp.sql"
age -r "$BACKUP_AGE_RECIPIENT" -o "$BACKUP_DIR/bfo-$stamp.tar.gz.age" "$BACKUP_DIR/bfo-$stamp.tar.gz"
sha256sum "$BACKUP_DIR/bfo-$stamp.tar.gz.age" > "$BACKUP_DIR/bfo-$stamp.tar.gz.age.sha256"

# Copy the encrypted artifact and checksum to a separate, access-controlled account/bucket.
aws s3 cp "$BACKUP_DIR/bfo-$stamp.tar.gz.age" "s3://<OFFSITE-BACKUP-BUCKET>/bfo/"
aws s3 cp "$BACKUP_DIR/bfo-$stamp.tar.gz.age.sha256" "s3://<OFFSITE-BACKUP-BUCKET>/bfo/"
```

Important: Supabase's CLI dump excludes Supabase-managed schemas such as `auth` and `storage` by default. It is not, by itself, a complete recovery plan for future Auth identities or Storage objects. The live project currently has zero Auth users and zero Auth UUID mappings. Before provisioning Auth users, either enable platform-managed daily backups on an eligible plan, or add and test an approved Auth-user export/re-invitation recovery process. Do not manually recreate or overwrite Supabase-managed `auth` tables. Storage object bytes also require their own off-site backup if BFO begins storing files there.

Set a daily schedule, encryption-key escrow, retention (minimum 30 daily, 12 monthly unless policy requires more), object versioning/immutability, least-privilege upload credentials and alerting on missed/failed backups. Keep the backup account separate from the application, GitHub and Supabase admin credentials.

### Restore drill

1. Create or reserve an isolated recovery project; never restore over production for a drill.
2. Download an encrypted backup, verify its SHA-256 checksum, decrypt it in the recovery environment and unpack it.
3. Restore roles, schema and data using the Supabase restore guide. Revoke broad default `anon` / `authenticated` privileges before schema restore, and reset custom-role passwords after restore—Supabase dumps do not include custom-role passwords.
4. Reapply the RLS migrations if the restore target does not include them; verify all 26 tables have both RLS enabled and forced, and that tenant policies are present.
5. Verify profile/org/membership counts, invoice and purchase totals, journal line totals, balanced journal entries, foreign keys, indexes and Auth/user mappings.
6. Record backup timestamp, restore timestamp, RPO, RTO, row-count comparison, test evidence and issues. A backup is not considered verified until this succeeds.

The GitHub Actions restore rehearsal tests a disposable CI Postgres database only. It is not a backup of the live Supabase project and does not satisfy the production restore gate.

## 6. Go-live checklist

- [ ] Founder Auth identity created, email confirmed, mapped and MFA-protected.
- [ ] All existing BFO accounts have verified Auth UUID mappings and invitations accepted.
- [ ] The organisation without an active OWNER is reconciled by an authorised owner.
- [ ] `bfo_app` login password is provisioned in a secret manager and direct runtime connection passes startup checks.
- [ ] Staging Auth, RLS, RBAC, IDOR and pooled-connection tests pass using `bfo_app`.
- [ ] Encrypted daily off-site backup is scheduled, monitored and retained.
- [ ] Clean-project restore drill is successful and RPO/RTO are recorded.
- [ ] Production hosting secrets, monitoring, alerts, rollback and incident access are configured.
- [ ] CI verify, smoke and backup/restore rehearsal all pass for the exact PR commit.

**Do not merge/deploy to production until every box is checked.**

## Password recovery (Supabase Auth)

BFO's password recovery uses Supabase Auth email recovery while keeping the application session in HttpOnly cookies.

Before enabling the feature in production:

1. In Supabase **Authentication → URL Configuration**, set the Site URL to `https://bfo-davan-prod.vercel.app`.
2. Add `https://bfo-davan-prod.vercel.app/reset-password` to **Additional Redirect URLs**. BFO passes this fixed URL as `redirect_to` on the recovery request; it must be allow-listed even though the preferred custom email template uses the server-side TokenHash callback.
3. Copy `supabase/templates/password-recovery.html` into Authentication → Email Templates → **Reset Password**. This template uses Supabase's one-time `TokenHash` and BFO's server-side `/auth/recovery/confirm` handler, so access and refresh tokens are not exposed in the browser URL.
4. Configure production SMTP in Supabase Auth before launch. The built-in email service has low rate limits and is intended for testing.
5. Keep `BFO_APP_ORIGIN=https://bfo-davan-prod.vercel.app` set for Production. The recovery endpoint constructs its redirect from this fixed origin; callers cannot supply an external redirect URL.

The flow is:
- `POST /api/auth/password-reset/request` asks Supabase to send a recovery email. The response is intentionally generic to avoid account enumeration.
- Preferred path: the email's one-time TokenHash is sent to `GET /auth/recovery/confirm`, which verifies it with Supabase server-to-server, stores the resulting Auth session in HttpOnly cookies, and redirects to `/reset-password`.
- Compatibility path: if the default Supabase email template is used, the redirect returns the recovery session in the URL fragment. The page immediately removes the fragment from browser history and exchanges the recovery tokens with `POST /api/auth/password-reset/session`.
- `POST /api/auth/password-reset/complete` only updates the password when the verified Supabase user matches the short-lived recovery marker. It ends the recovery session after success; the user signs in again with the new password.

The feature does not use the PostgreSQL `bfo_app` password, does not expose Supabase secrets to the browser, and does not use an Admin/service-role key.



## 8. Current Auth invitation limitation — 22 December 2026

- Public signup remains disabled while BFO runs in Supabase Auth mode.
- Team and platform-admin member creation routes now fail closed unless the target BFO profile already has a verified auth_user_id mapping. Legacy local-password creation is not allowed to masquerade as a Supabase invitation.
- A complete invitation flow is not yet implemented. It must call Supabase Auth Admin inviteUserByEmail from a trusted server using a dedicated server-only SUPABASE_SECRET_KEY (sb_secret_...), use the configured Invite user email template, allow-list the invitation redirect, verify the accepted Auth identity, and create/link the BFO profile plus intended memberships transactionally.
- The Supabase secret key bypasses RLS. Never put it in NEXT_PUBLIC_*, browser bundles, Git or logs. Do not configure this secret until the server-side invite route and audit tests exist.
- Until then, existing linked Auth users can be added to workspaces, but unlinked/new users cannot be provisioned through the in-app team/admin invitation buttons. Treat that as a known product limitation, not a successful invite.
