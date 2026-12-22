# Subscription payments — status & roadmap (before commercial launch)

**Status: entitlement *enforcement* exists; payment *collection* does not.**

What works today:

- Plans & pricing (GO / PLUS / PRO, monthly + yearly, +18% GST) — `src/lib/pricing.ts`.
- Entitlement enforcement in `guard()` (`src/lib/api.ts`): expired trial →
  402 `TRIAL_EXPIRED`, plan limits (seats / warehouses / OCR) → 402
  `PLAN_LIMIT`, quota tracking in `ocr_usage`.
- Admin override: superadmins can change `organizations.plan`, extend or
  clear trials via `PATCH /api/admin/orgs/:id`.

What is missing (the gap this issue tracks):

- No checkout or verified webhook. Customer plan changes through
  `PATCH /api/settings` are now blocked; platform superadmins retain a manual
  operational override. Do not enable paid self-service until checkout,
  signature-verified webhooks, subscription state and reconciliation are live.

## Integration plan (Razorpay recommended for India)

1. **Checkout**
   - Create an order server-side (`POST /api/billing/checkout`) with
     Razorpay Orders API; amount = plan price incl. 18% GST.
   - Frontend opens Razorpay Checkout (UPI / cards / netbanking).
2. **Verified payment webhook**
   - `POST /api/billing/webhook` — verify `X-Razorpay-Signature` with
     HMAC-SHA256 of the raw body using `RAZORPAY_WEBHOOK_SECRET`
     (never trust the client-side redirect alone).
   - Handle `payment.captured` / `subscription.charged` → record the
     payment, then set `organizations.plan` + `period_end`.
3. **Subscription state**
   - New table `subscriptions` (provider, entity id, plan, cycle end,
     status) linked to `organizations`.
   - Store `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`
     as env vars (add to `.env.example`).
4. **Entitlement enforcement**
   - `guard()` already gates writes on trial/plan; extend the same check to
     `subscriptions.status` (active / past_due → grace, cancelled → reads
     only, writes → 402 `SUBSCRIPTION_REQUIRED`).
   - Self-serve plan switches via `/api/settings` become checkout sessions
     instead of direct updates (keep the direct path for superadmins only).
5. **Testing & go-live**
   - Razorpay test-mode keys → webhook signatures verified in smoke.
   - Live keys, webhook URL registered (`https://gensolutions.in/api/billing/webhook`),
     refund/cancellation policy, GST invoice generation for subscriptions.

## Interim (until a provider is chosen)

Customer plan switching is disabled until checkout and webhook verification
are implemented. Platform superadmins may use the manual override for
controlled testing. **Do not market paid plans or accept subscription money
before steps 1–4 are live.**

Decision needed from the founder: payment provider (Razorpay vs Stripe) and
a business account for settlements.
