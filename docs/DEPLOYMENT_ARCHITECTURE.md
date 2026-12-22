# BFO — Deployment Architecture & Hosting Readiness

**Re-audited:** 22 December 2026

## Current deployment architecture

BFO is a Next.js 15 / React 19 application deployed through Vercel's Git integration.

```text
Developer push / merged PR
          |
          v
GitHub main
  - source code
  - schema + migrations
  - GitHub Actions CI
          |
          v
Vercel build
  - Node.js 24.x
  - npm ci
  - next build
          |
          v
Vercel Production deployment
  - Next.js pages + Route Handlers
  - server-side secrets / env vars
  - HTTPS + CDN
          |
          | verified TLS + Supavisor transaction pooler
          v
Supabase PostgreSQL 17.12 (Mumbai)
  - restricted bfo_app connection role
  - 26/26 tables RLS-enabled and FORCE RLS
  - 98 policies
```

## Verified live state

| Item | Current state |
|---|---|
| GitHub repository | shriramdawange/BFO---BUSINESS-FINANCE-OS-by-DAVAN-TECHNOLOGIES |
| Production branch | main |
| Framework/runtime | Next.js 15.5.29 / Node.js 24.x |
| Vercel project | bfo-davan-prod |
| Production domain | Default Vercel domain bfo-davan-prod.vercel.app |
| Production deployments | Latest merged release from PR #24 marked READY |
| Database | Supabase PostgreSQL 17.12, Mumbai |
| Runtime DB role | bfo_app; TLS root CA validation required |
| Liveness | GET /api/health |
| Readiness | GET /api/ready (must pass before authenticated operations) |

## Hosting eligibility and cost gate

The connected Vercel team is on Hobby. Vercel's current Terms state that Hobby is for personal or non-commercial use; BFO is a commercial SaaS product. Move to an eligible commercial plan or another commercially permitted host before using this deployment for real customer business data. Do not treat a green build or a READY deployment as approval for commercial use.

Supabase is currently Free. The Free plan has no automatic daily backups; Supabase recommends manual CLI exports and offsite backups. Paid Pro includes daily backups retained for seven days. Any upgrade or provider spend requires founder approval.

## Environments and secrets

- Production: Vercel Production environment currently contains the Supabase URL/publishable key, fixed app origin, encrypted DATABASE_URL, encrypted PG_SSL_CA_CERT, PG_SSL_REJECT_UNAUTHORIZED=true, pool size and demo/destructive-seed guards.
- Preview: a separate Preview Supabase/database secret set is not provisioned; do not use production data/secrets as a substitute for staging.
- Never expose DATABASE_URL, the Supabase root CA, or any future Supabase secret/service key through NEXT_PUBLIC_*.
- Use separate projects/credentials for staging and production before accepting customer data.

## Remaining launch gates

1. **Commercial hosting:** move from Vercel Hobby to an eligible commercial plan/host.
2. **Custom domain:** choose the BFO hostname, configure DNS and SSL, then verify public access and Vercel deployment protection.
3. **Staging:** create a separate Supabase staging project and configure Preview env vars.
4. **Database credential:** rotate bfo_app to a unique high-entropy secret and update Supabase/Vercel together.
5. **Backups:** scheduled encrypted offsite logical backups plus a verified clean restore.
6. **Auth operations:** configure Supabase recovery email/SMTP, link the founder profile, and implement secure Auth Admin invitations.
7. **Storage and integrations:** configure Cloudinary or another object store; separately decide OCR and AI providers.
8. **Payments:** choose a payment provider, implement checkout and signature-verified webhooks. Customer self-service plan changes remain disabled until that is live.
9. **External verification:** test /api/health and /api/ready in a real browser against the canonical production domain.

## Release rule

A Vercel build marked READY means code deployment succeeded. It does not prove database readiness, commercial plan eligibility, email delivery, backup recoverability, subscription collection or end-to-end merchant workflows. BFO is deployed, but it is not yet cleared for commercial customer data or payment collection.
