# Groundwork

Project OS for residential landscape design-build firms: one job record from first call to warranty.
Spec: v0.1 (see project thread). This repo currently implements **Phase 1 (Foundation)** and **Phase 2 (Estimating core)**.

## Run it

Requires Node 20+ and Postgres 14+.

```bash
cp .env.example .env            # set DATABASE_URL
npm install
npx prisma migrate deploy       # or: npx prisma migrate dev
npm run seed                    # demo firm: 11 users, 62 catalog items, 10 assemblies, 15 jobs (one per lifecycle stage)
npm run dev                     # http://localhost:3000 → pick a person on the sign-in page
```

Tests:

```bash
npm test                        # unit tests: formulas, unit engine, pricing math, lifecycle, permissions, acceptance test 2
npm run build && npm start &    # then:
node e2e/flow.mjs               # browser end-to-end (needs Chrome; CHROME=/path/to/chrome). Creates data; re-run `npm run seed` after.
```

## Stack
Next.js 15 (App Router, server components + server actions), TypeScript, Prisma 6 + Postgres, Tailwind 4. Vitest for unit tests, Playwright-core for the e2e script.

## Layout
- `src/lib/` — domain logic. Pure, tested: `formula.ts` (safe assembly formula evaluator), `units.ts` (conversion graph), `estimate-math.ts` (cost/price/margin, assembly expansion, purchase list), `lifecycle.ts` (state machine), `permissions.ts`. DB-backed: `services.ts`, `audit.ts`, `session.ts`.
- `src/app/actions.ts` — every mutation (server actions), each permission-checked and audit-logged.
- `src/app/(app)/` — screens: dashboard, jobs, job detail, estimate builder + purchase list, clients, catalog, assemblies, audit log, team/settings.
- `prisma/` — schema, migrations, seed.
- `docs/research/`, `docs/design/` — research findings and per-module design notes.

## Demo sign-in
`/login` is a "sign in as" picker (cookie). It is a placeholder for real auth; everything goes through `getCurrentUser()` in `src/lib/session.ts`.
Try: **Maya** (owner), **Riley** (estimator), **Diego** (crew: scope only, no cost), **Priya** (freelance designer guest: one job, no cost).
