# BFO — Deployment Architecture & Hosting Selection

*Evaluated 2026-12-19 from the current GitHub Student Developer Pack offers
and BFO's actual requirements. No purchase or credit consumption has been made.*

## Requirements for BFO hosting

- Next.js 15 / Node22 runtime, `npm ci && npm run build && npm start`
- Custom domain + SSL for `gensolutions.in` (later — founder go-signal)
- Env vars for secrets; outbound HTTPS to Supabase Mumbai, OpenRouter, Cloudinary
- Persistent filesystem **not** required (all state lives in Supabase/Cloudinary)
- ~512 MB RAM is enough for the pilot (build happens at deploy; runtime is I/O bound)
- **Commercial use must be permitted** (this is a business product)

## Provider comparison (Student Pack)

| Option | Offer | Commercial use | Fit for BFO | Verdict |
|---|---|---|---|---|
| **Heroku (Student)** | $13/mo for 24 months (~$312 credits), Basic dyno $7/mo, Eco $5/mo (sleeps) | Permitted on paid dynos | Full Node support, custom domain + SSL, config vars, logs; DB stays on Supabase (no need to spend credits on Heroku Postgres) | **Selected for staging & pilot** — Basic (never Eco: merchants must not hit a sleeping dyno) |
| Azure for Students | $100 /12 months, no card | Programme targets education/research/testing — **not** intended for commercial SaaS | Would work technically (VM) but terms risk | Rejected for production; acceptable only for non-production experiments |
| Vercel (connected app) | Hobby free / Pro $20 | Hobby is not appropriate for commercial SaaS at scale; Pro is real money | Excellent Next.js fit, but no student credit path here | Future option when budget allows — not part of student-credit plan |
| Supabase (current) | Free: 500 MB DB, pauses after ~1 wk idle | Fine for dev/staging with synthetic data | **Database only** — never the app host | Keep Free for dev; **Pro ($25/mo) required before real customer data** (backups, no pause) |

## Selected architecture

```
gensolutions.in ──► Heroku Basic dyno ($7/mo from student credits)
                       │  Next.js production server (Node 22.x)
                       │  env: DATABASE_URL (bfo_app), secrets
                       ├────────► Supabase PostgreSQL — Mumbai (DB only)
                       ├────────► Cloudinary (images, when configured)
                       └────────► OpenRouter (AI, optional)
GitHub Actions ───────► CI on every push (typecheck → unit → build → smoke)
```

Staging = this exact stack with **synthetic data only**. Production = same
stack after the readiness checklist is all-PASS and the founder gives the
deploy go-signal.

## Cost estimate (pilot phase)

| Item | Cost | Notes |
|---|---|---|
| Heroku Basic dyno | $7/mo | Covered by student credits ($312 total over 24 months; unused credit does not roll over monthly) |
| Supabase Free | $0 | Dev/staging; **not** for real customer data |
| Supabase Pro | $25/mo | **Required before commercial launch** (daily backups, no auto-pause) — founder approval needed |
| Cloudinary Free | $0 | ~25 GB storage/transform limits — fine for pilot |
| OpenRouter AI | pay-per-use | Optional; disable (no key) to run at $0 |
| Domain `gensolutions.in` | already owned | — |
| **Pilot total** | **$0/mo out-of-pocket** (credits + free tiers) | **Commercial start: ~$32/mo** (Heroku Basic + Supabase Pro) |

Hard constraints honoured: no GPU/AI VM, no separate database server, no
purchase made, no student credits consumed without approval.

## Resource requirements

- Dyno: Basic-1x (512 MB) — build step runs in a separate build phase; watch
  memory during first deploy (runbook has the check).
- Database: stays on Supabase Mumbai (region `ap-south-1`) — <5 ms app↔DB when
  app is deployed in a nearby region; Heroku has no Mumbai region, so choose
  the closest available (Oregon/Virginia ≈150–200 ms to Mumbai) — acceptable
  for a pilot; revisit if latency matters (e.g. Vercel ap-south-1 later).
- Scaling path: Heroku standard dynos → Supabase Pro compute — no re-architecture.
