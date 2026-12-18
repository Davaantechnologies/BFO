/**
 * Public pricing for the Maharashtra launch (researched against Zoho Books,
 * myBillBook and Vyapar — Dec 2026). Marketing copy only; entitlements are
 * enforced server-side by PLANS in lib/plans.ts and must stay in sync.
 * All prices in INR; 18% GST extra as applicable.
 */

export type PlanCode = 'GO' | 'PLUS' | 'PRO';

export type PricingPlan = {
  code: PlanCode;
  name: string;
  tagline: string;
  monthly: number; // ₹ per month, billed monthly
  yearly: number; // ₹ per year, billed yearly (~2 months free)
  popular?: boolean;
  features: string[];
};

export const PRICING: Record<PlanCode, PricingPlan> = {
  GO: {
    code: 'GO',
    name: 'GO',
    tagline: 'For solo owners getting started',
    monthly: 349,
    yearly: 2999,
    features: [
      'Unlimited GST invoices & receipts',
      'Purchases, suppliers & payments',
      'Stock, barcode scanning & reorder alerts',
      'GSTR-1 / GSTR-3B ready reports',
      '2 team seats · 1 warehouse',
      '20 AI document scans / month',
    ],
  },
  PLUS: {
    code: 'PLUS',
    name: 'PLUS',
    tagline: 'For growing shops & distributors',
    monthly: 749,
    yearly: 6999,
    popular: true,
    features: [
      'Everything in GO',
      'POS billing with live counter mode',
      'Expenses, cashbook & profit insights',
      'AI insights & finance assistant',
      'Custom invoice & receipt design',
      '6 team seats · 3 warehouses',
      '200 AI document scans / month',
    ],
  },
  PRO: {
    code: 'PRO',
    name: 'PRO',
    tagline: 'For multi-branch businesses & CAs',
    monthly: 1499,
    yearly: 13999,
    features: [
      'Everything in PLUS',
      'Professional Services Console (your CA)',
      'Bulk import / export of masters & data',
      'Priority support & onboarding help',
      '100 team seats · 50 warehouses',
      '10,000 AI document scans / month',
    ],
  },
};

export const PLANS_LIST: PricingPlan[] = [PRICING.GO, PRICING.PLUS, PRICING.PRO];

export const GST_NOTE = 'All prices in ₹ + 18% GST. Cancel anytime.';

export const FAQS: Array<{ q: string; a: string }> = [
  {
    q: 'How does the 1-month free trial work?',
    a: 'Every new workspace gets a full month of BFO free — no credit card, no commitment. You get the PLUS experience during the trial, and we remind you before it ends. Your data stays yours whether you upgrade or not.',
  },
  {
    q: 'Which plan should I pick?',
    a: 'GO is built for solo owners who mainly need billing, purchases and GST reports. PLUS adds POS, expenses, AI insights and more seats — our most popular plan for shops and distributors. PRO adds the accountant console, bulk operations and priority support for multi-branch businesses.',
  },
  {
    q: 'Is GST included in the price?',
    a: 'Prices are exclusive of GST. An additional 18% GST applies on the subscription, as with most business software in India. You receive a proper tax invoice for your subscription.',
  },
  {
    q: 'What happens to my data if I stop paying?',
    a: 'Nothing is deleted. When a trial or subscription ends, billing is paused and your books become read-only until you upgrade — invoices, stock, customers and reports all stay exactly where they are.',
  },
  {
    q: 'Can my accountant work on my books?',
    a: 'Yes — the Professional Services Console (included in PRO, or as an add-on) gives your CA a separate secure login to prepare GST returns, reconcile ITC and keep your books without touching day-to-day billing.',
  },
  {
    q: 'How do I pay? Do you support UPI?',
    a: 'Subscriptions are billed monthly or yearly by card/UPI net-banking via our payment partner. Annual billing saves you roughly two months versus monthly.',
  },
];
