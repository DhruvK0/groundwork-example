# Groundwork

Project OS for residential landscape design-build firms: one job record from first call to warranty.
Spec: v0.1 (see project thread). All seven build phases are implemented: foundation, estimating, sell (pipeline, design, proposals, e-sign, deposits), build (scheduling, crews, time, daily logs, purchasing), change orders, money (billing, payments, job costing, WIP, commissions, QuickBooks) and close out (warranty, client portal, owner dashboard). See `docs/status.md`.

## Run it

Requires Node 20+ and Postgres 14+.

```bash
cp .env.example .env            # set DATABASE_URL; Stripe and QuickBooks keys are optional
npm install
npx prisma migrate deploy       # or: npx prisma migrate dev
npm run seed                    # demo firm: 17 people, 3 crews, 62 catalog items, 10 assemblies, 15 jobs (one per lifecycle stage),
                                # each walked through the real flows (proposals signed, deposits paid, POs, time, COs, invoices, warranty)
npm run dev                     # http://localhost:3000 → pick a person on the sign-in page
```

Tests:

```bash
npm test                        # unit tests: formulas, units, pricing, lifecycle, permissions, fees, WIP, commissions, aging, CO math
npm run build && npm start &    # then, each on a fresh `npm run seed`:
node e2e/flow.mjs               # Phases 1–2 in a browser (needs Chrome; CHROME=/path/to/chrome)
node e2e/full.mjs               # Phases 3–7: sell → e-sign → deposit, schedule drag, crew time, change order, billing, warranty
npx tsx scripts/smoke.ts        # loads every screen as every role and every client link (BASE=http://localhost:3000)
```

## Deploy to Vercel

1. On vercel.com: **Add New → Project**, import this GitHub repo. Framework preset: Next.js (detected). No settings to change.
2. Before or after the first deploy, open the project's **Storage** tab and add a Postgres database connected to all environments. **Prisma Postgres** (sets `DATABASE_URL` direct and `DATABASE_URL_POOLED`) and **Neon** (sets `DATABASE_URL` pooled and `DATABASE_URL_UNPOOLED`) both work.
3. Deploy (or **Redeploy** if the first build ran before the database existed).

The `vercel-build` script runs migrations over the direct connection, seeds the demo firm only if the database is empty, then builds. Redeploys keep your data; run `npm run seed` against the database to reset it.
Uploaded files are stored in Postgres (`FileBlob`), 4 MB per upload. Payments, QuickBooks and email stay in test/simulated mode until their keys are set.
The sign-in picker is a demo: anyone with the URL can act as any user, so share the link only with people you trust (or turn on Vercel Deployment Protection).

## Stack
Next.js 15 (App Router, server components + server actions), TypeScript, Prisma 6 + Postgres, Tailwind 4. Vitest for unit tests, Playwright-core for the e2e script.

## Layout
- `src/lib/` — domain logic. Pure, tested: `formula.ts` (safe assembly formula evaluator), `units.ts` (conversion graph), `estimate-math.ts` (cost/price/margin, assembly expansion, purchase list), `lifecycle.ts` (state machine), `permissions.ts`. DB-backed: `services.ts`, `audit.ts`, `session.ts`.
- `src/lib/` (Phases 3–7): `sell.ts` (design approval, proposals, e-sign), `contract.ts` (baseline + approved COs), `build.ts` (tasks, schedule, time, POs), `changeorders.ts`, `billing.ts` / `billing-math.ts` (schedule, invoices, payments, WIP, commissions), `closeout.ts` (warranty), `qbo.ts` (QuickBooks), `stripe.ts`.
- `src/app/actions.ts`, `src/app/act/*.ts` — every mutation (server actions), each permission-checked and audit-logged.
- `src/app/(app)/` — staff screens: dashboard, pipeline, design board, jobs (tabs: overview, sales & design, build, change orders, money, warranty), schedule, crew today, receivables, WIP, commissions, warranty, QuickBooks, outbox, catalog, assemblies, audit log, settings.
- Client pages, no account needed: `/p/[token]` proposal + e-sign, `/pay/[token]` invoice payment, `/co/[token]` change order approval, `/portal/[token]` client portal, `/f/[org]` web lead form.
- `prisma/` — schema, migrations, seed.
- `docs/research/`, `docs/design/` — research findings and per-module design notes.

## Demo sign-in
`/login` is a "sign in as" picker (cookie). It is a placeholder for real auth; everything goes through `getCurrentUser()` in `src/lib/session.ts`.
Try: **Maya** (owner), **Jordan** / **Sam** (sales), **Riley** (estimator), **Casey** (production manager), **Pat** (office), **Lena** (crew: phone view, no cost), **Priya** (freelance designer guest: one job, no cost).

## Integrations
- **Payments:** with `STRIPE_SECRET_KEY` the pay page opens Stripe Checkout (card or ACH) and `/api/stripe/webhook` records the payment. Without it, a test-mode simulator records the payment the same way. Passing processing fees to the client is off by default (Settings).
- **QuickBooks Online:** pushes customers, invoices, payments, vendors and bills, and pulls payments. Without OAuth credentials it runs in simulated mode and logs every payload on `/integrations/quickbooks`.
- **Email:** no provider is connected; every client email is recorded on `/outbox`.
