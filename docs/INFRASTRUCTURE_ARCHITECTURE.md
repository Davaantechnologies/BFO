# BFO — Current Infrastructure & Architecture

**Re-audited:** 22 December 2026  
**Application:** Business Finance OS by Davaan Technologies  
**Release state:** deployed foundation; commercial launch gates remain open.

## System overview

```text
Browser / merchant devices
          |
          | HTTPS
          v
Vercel — Next.js 15 / React 19 / Node.js 24
  - Merchant portal and platform-admin portal
  - Next.js Route Handlers / server APIs
  - Supabase Auth session cookies (HttpOnly)
  - Static startup configuration validation
  - /api/health = liveness
  - /api/ready  = live database-role readiness
          |
          | TLS with Supabase root CA
          | Shared Supavisor Transaction Pooler
          | restricted bfo_app role (NOINHERIT, no superuser/RLS bypass)
          v
Supabase — PostgreSQL 17.12, Mumbai
  - 26 public app tables
  - RLS enabled + forced on all 26
  - 98 tenant/security policies
  - Auth identities / BFO UUID mapping
          |
          +--> optional providers (not yet production-configured)
                 - Cloudinary/object storage: images and documents
                 - OCR provider: invoice image extraction
                 - OpenRouter: AI assistant / insights
                 - Payment provider: checkout + signed webhooks

GitHub
  - source of truth (main)
  - GitHub Actions CI: Node 24, typecheck, unit tests,
    schema/RLS regression, production build, smoke, CI backup/restore
  - Vercel Git integration builds Preview and Production deployments
```

## Current component responsibilities

| Component | Responsibility | Current state |
|---|---|---|
| GitHub main | Version-controlled application source and schema | PRs #20–#24 merged |
| GitHub Actions | Typecheck, tests, schema/RLS regression, build, smoke, disposable backup/restore | Passing on merged PR runs |
| Vercel bfo-davan-prod | Next.js app hosting, serverless API routes, CDN, HTTPS, deployments | Production deployments READY; current team is Hobby |
| Supabase Auth | User password login, access-token validation, recovery and session identity | Code present; founder mapping and customer invites still operationally incomplete |
| Supabase PostgreSQL | Financial/business system of record | PostgreSQL 17.12, Mumbai, ACTIVE_HEALTHY |
| src/lib/db.ts | pg pool, transactions, transaction-local verified JWT claims, strict TLS and runtime role validation | Restricted role/TLS path present |
| src/instrumentation.ts | Fail-closed static environment/security validation only | No live DB round trip at cold start |
| GET /api/health | Liveness; no DB dependency | Implemented |
| GET /api/ready | Live DB connection + role readiness | Implemented; live browser proof pending |
| RLS policies | Tenant isolation at PostgreSQL layer | 26/26 forced, 98 policies |
| Password recovery | Supabase TokenHash callback, HttpOnly short-lived recovery marker, password update | Merged; SMTP/template setup and E2E verification pending |
| Payments | Subscription purchase, signed webhooks, subscription lifecycle | Not implemented; customer self-upgrade blocked |
| Cloudinary | Object storage/image CDN | Not configured |
| OCR | External invoice OCR | Not configured; sample/text paths only |
| OpenRouter | AI assistant and insights | Optional provider not configured |

## Database security

The application uses the Supabase Shared Pooler in Transaction mode. The application role is bfo_app, never postgres or service_role. Production checks require:

- PostgreSQL URI with sslmode=require or stricter.
- PG_SSL_REJECT_UNAUTHORIZED=true and the Supabase root CA in server-only PG_SSL_CA_CERT.
- Runtime username bfo_app (project-qualified pooler usernames are accepted).
- Live role: LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS.
- Each database request uses a transaction and applies verified Supabase JWT claims using transaction-local set_config(..., true); claims are not stored at pooled-session scope.

The live database has 26/26 public tables with RLS enabled and forced, and 98 policies. Security Advisor still warns that leaked-password protection is disabled.

## Liveness vs readiness

- GET /api/health answers whether the Next.js process is running. It must remain independent of PostgreSQL.
- GET /api/ready performs a live query and confirms that the connection is really using bfo_app. A 503 means the service is not ready for authenticated/business operations.
- Instrumentation validates security configuration but does not open a network database connection at each serverless cold start. This prevents a transient pooler interruption from taking down every public page.

## Tenant/user provisioning model

Public registration is disabled in Supabase Auth mode. A BFO application profile is not itself a Supabase login: each user must have a verified Supabase Auth identity, and public.users.auth_user_id must map to that UUID before the profile can be used. The current hardening branch makes legacy team/admin local-password creation paths fail closed for unlinked profiles. A secure email invitation flow using the Supabase Auth Admin API is a separate remaining feature and requires a server-side Supabase secret key; it must never be exposed to the browser.

The founder bootstrap is the only self-service initial platform-admin path. It requires the confirmed founder Auth identity and should be completed through the normal BFO login flow.

## Current hosting limitations

- The Vercel project is currently on the Hobby plan. Vercel's Terms restrict Hobby to personal/non-commercial use; BFO must move to an eligible commercial plan/host before commercial customer use.
- No custom BFO domain is attached yet. Only default Vercel domains are configured; domain, DNS, SSL and external access protection must be verified.
- A separate staging environment with its own Supabase project and Preview variables is not established.
- Supabase Free has no automatic daily backups. A scheduled encrypted offsite backup and clean restore test are required before production financial data.
- DATABASE_URL and the root CA exist as sensitive Vercel Production variables. Rotate the current bfo_app password to a strong random credential before real customer data.
