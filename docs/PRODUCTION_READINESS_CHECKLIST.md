# BFO — Production Readiness Checklist

**Re-audited:** 22 December 2026  
**Current release baseline:** GitHub main after PRs #20–#24  
**Decision:** **NOT READY FOR COMMERCIAL CUSTOMER DATA**. The code and deployment foundation is live, but identity provisioning, backup/recovery, commercial hosting, storage, verified payment collection, and production end-to-end evidence remain open.

Classification: **PASS** means implemented and supported by a completed test or live query; **PARTIAL** means code exists but a live operational proof is missing; **BLOCKED** means a credential, provider, approval, or owner decision is required; **NOT TESTED** means no evidence has been collected.

## Current readiness gates

| Gate | Status | Evidence / remaining work |
|---|---|---|
| GitHub main / production build | **PASS** | PRs #20–#24 merged. Latest Node 24 main deployment is Vercel READY. |
| CI verification | **PASS** | TypeScript, unit tests, schema application, RLS regression, production build, smoke tests, and disposable PostgreSQL backup/restore passed on the relevant merged PR runs. |
| Node runtime compatibility | **PASS** | package.json, lockfile and CI use Node 24.x; @zxing/library 0.23.0 requires Node >=24. |
| Supabase PostgreSQL health | **PASS** | Project ACTIVE_HEALTHY, PostgreSQL 17.12, Mumbai region. |
| Tenant RLS | **PASS — database controls** | 26/26 public tables have RLS enabled and forced; 98 policies. CI tenant-isolation regression passes. |
| Runtime DB identity / TLS | **PARTIAL** | Restricted bfo_app role and strict CA verification are configured; readiness is separated from cold start. Browser check of /api/ready against the active production alias is still required. |
| Runtime DB password strength | **BLOCKED** | The current bfo_app password must be rotated to a unique high-entropy secret, with Supabase and Vercel updated together. Do not paste it into Git or chat. |
| Cold-start resilience | **PASS — code/CI** | Instrumentation performs fail-closed static config validation only. /api/health is liveness; /api/ready performs the live restricted-role check. Full production browser proof is pending. |
| Supabase Auth login | **PARTIAL** | Password login, verified access-token checks, HttpOnly cookies, transaction-local JWT claims and founder bootstrap exist. One confirmed founder Auth identity exists, but it is not yet linked to a BFO profile. |
| Founder platform ADMIN | **PASS — provisioned** | Founder profile is pre-provisioned as ACTIVE / platform_role=ADMIN and linked to the existing email-confirmed Supabase Auth UUID by migration `20261223150000_seed_founder_platform_admin.sql`. No first-login bootstrap or existing-admin precondition is required. Login still requires the founder's own valid Supabase Auth credentials. |
| Password recovery | **PARTIAL** | Forgot/reset pages, TokenHash callback, HttpOnly recovery session and tests are merged. Supabase URL allow-list, email template and production SMTP still need dashboard setup and an end-to-end test. |
| Customer/team invitations | **BLOCKED — secure invite flow not implemented** | Public signup is disabled. PR #25 makes member/tenant provisioning fail closed unless an existing profile is linked to a Supabase Auth UUID. A proper Auth Admin invite API needs a server-only Supabase secret key, invite template and callback flow. |
| Leaked-password protection | **BLOCKED** | Supabase Security Advisor still reports the Auth leaked-password protection warning. Enable it in Supabase Auth password security settings. |
| Workspace ownership | **BLOCKED — manual verification** | One existing organisation has zero active OWNER memberships. Identify and verify its authorised owner before changing membership. Do not assign ownership automatically. |
| Paid plan entitlement | **PASS — guardrail** | Customer plan edits through PATCH /api/settings return 409 until checkout/payment verification exists. Platform-superadmin manual override remains. |
| Subscription checkout / webhooks | **BLOCKED** | No provider checkout, signature-verified webhook, subscription state/reconciliation, refund/cancellation handling, or subscription GST invoice flow. |
| File/image storage | **BLOCKED** | Cloudinary is not configured. Current data-URL fallback is not an acceptable multi-tenant production storage strategy. |
| OCR integration | **BLOCKED / graceful fallback** | External OCR endpoint and server-side API key are not configured. Sample/text parsing works; external invoice-image OCR is not proven. |
| AI provider | **OPTIONAL / NOT ENABLED** | No production OpenRouter key/model configured. AI features return their documented disabled response. Do not market AI functions as live until enabled and tested. |
| Automated backups | **BLOCKED** | Supabase Free has no automatic daily backups. No scheduled offsite logical backup or live restore drill is recorded. CI restore tests cover only disposable databases. |
| Separate staging environment | **BLOCKED** | No dedicated staging Supabase project plus protected Vercel Preview env set. Preview variables are not provisioned for safe production-like testing. |
| Commercial hosting plan | **BLOCKED — founder decision** | Vercel team is on Hobby. Vercel's terms limit Hobby to personal/non-commercial use. Select an eligible commercial plan/host before commercial use. |
| Public domain / access protection | **BLOCKED — founder decision + verification** | Only default Vercel domains are attached; no custom BFO domain is configured. Review SSO/deployment protection and externally test public access after domain/DNS setup. |
| Admin MFA / operational monitoring | **NOT TESTED** | Require MFA/AAL2 for platform admins and set alerts for auth failures, DB saturation, runtime errors, and denied cross-tenant requests. |
| Manual browser QA | **NOT TESTED** | Test login/recovery, onboarding, billing/POS, barcode scanner, purchases/OCR, GST reports, exports, responsive layout and slow-network behavior on real devices. |

## Confirmed live Supabase baseline

- Project: bfo-production (bkpwjmkihciwzacxghyj), Mumbai, PostgreSQL 17.12, ACTIVE_HEALTHY.
- Public application tables: 26; RLS enabled: 26; forced RLS: 26; RLS policies: 98.
- bfo_app: LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS.
- Confirmed Supabase Auth identities: 1 founder; founder BFO profile linked; active platform ADMIN profiles: 1 (founder).
- Five legacy BFO profiles remain. The demo owner@demo.com profile has had its legacy is_superadmin flag revoked; no business data or profile was deleted.
- Three organisations exist; Deccan Distributors has no active OWNER.
- Security Advisor warning: leaked-password protection disabled.

## Confirmed hosting baseline

- Vercel project: bfo-davan-prod; canonical default domain: bfo-davan-prod.vercel.app.
- Latest merged release includes TLS root CA verification, Node 24 compatibility, password recovery, startup/readiness separation and unpaid-plan guards.
- Production variables are server-side/sensitive where required; no Supabase secret/service key is configured for the Auth Admin invitation flow.
- Vercel team is currently Hobby. Hobby is limited by Vercel's terms to personal/non-commercial use; do not use it as the commercial SaaS host.
- Supabase Free provides no automatic daily backups; use a verified offsite backup plan or select an appropriate paid plan.

## Immediate operator actions

1. **Founder account:** configure Supabase Auth reset email template, allow-listed redirect and SMTP; then complete founder password recovery/login. Verify the founder profile is linked and platform role is ADMIN.
2. **Database secret:** rotate bfo_app to a strong unique password in Supabase and update the encrypted Vercel Production DATABASE_URL in the same maintenance window. Never send the credential in chat.
3. **Security hardening:** enable Supabase leaked-password protection and require MFA for platform admins.
4. **Commercial hosting:** choose and approve a Vercel Pro/eligible commercial host and confirm the production region/availability requirements.
5. **Backups:** establish scheduled encrypted offsite backups, retention and a tested clean-project restore.
6. **Auth invitations:** provision SUPABASE_SECRET_KEY only after the server-side invite route is implemented; never expose it in NEXT_PUBLIC_*.
7. **Workspace owner:** verify who is authorised to own Deccan Distributors, then use the admin UI to restore a legitimate owner.
8. **Customer assets:** configure Cloudinary (or a chosen managed object store) and test tenant-isolated uploads.
9. **Payments:** choose Razorpay or Stripe, set up a merchant/settlement account, build server-side checkout and signature-verified webhooks, then test refunds/cancellations.
10. **Go-live verification:** browser-test /api/health (200) and /api/ready (200), then test full business workflows and monitor logs.

## Release rule

**Do not accept real customer financial data or subscription payments yet.** The code baseline is materially stronger and the app is deployed, but the operator-side identity, secret rotation, backup/recovery, commercial hosting and live user-flow gates above remain open. Never mark a gate PASS without current evidence.
