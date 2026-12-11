# Build status

## Phase 1 — Foundation ✅
Orgs, users, 8 roles, per-job guest grants with scopes, clients with multiple properties, jobs (the job *is* the lead),
15-stage lifecycle state machine with logged transitions and required lost reasons, append-only audit log, attachments
(local disk, permission-checked download), comments, team assignment.

## Phase 2 — Estimating core ✅
Catalog (62 items: material/labor/equipment/sub/other) with estimating + purchasing units and purchase increments;
unit engine (universal + item-specific conversions, chained by graph search); vendors with price history and preferred
vendor; assemblies (10) with named inputs and formula-driven components with waste/compaction; estimate builder with
sections, assembly lines that materialize editable component lines, catalog and misc lines, per-line/section/job cost,
price and margin, target-margin warnings, bulk markup, options (alternates + add-ons) with selection pricing,
versioning (duplicate, lock, primary); purchase list grouped by vendor in purchasing units.

## Phase 3 — Sell ✅
Pipeline board by stage with value, days in stage, overdue follow-ups and proposal status; CSV lead import; public web
lead form; follow-ups; site visits with checklist; design tasks (brief → concept → revisions → approved) with file
versions and client comments; design takeoff that becomes the estimate on approval; proposals from a locked estimate
with payment schedule, images and options; client proposal page with option selection, typed or drawn e-signature
(ESIGN/UETA consent, IP, user agent, SHA-256 document hash) and a signed PDF with certificate; signing creates the
contract baseline, billing schedule, deposit invoice, build tasks and commissions; paid deposit → Contract & deposit.

## Phase 4 — Build ✅
Crews with members and weekly hours; drag-and-drop schedule board (crew × day) with capacity and backlog in crew-weeks;
tasks from the signed scope; phone-first crew view (today's job, map link, clock in/out, tasks, daily log with photos);
time at each person's burdened rate becomes labor cost; purchase list net of ordered quantities; purchase orders per
vendor; receiving with actual bill amount; receipts for equipment, subs and other costs.

## Phase 5 — Change orders ✅
Structured change orders (add assemblies, items, misc. lines; credit signed scope at signed prices) with price, cost,
margin, hours and schedule impact; client approval by e-sign or recorded in person. Approval is one transaction that
updates contract value, adds a task, extends the schedule, adds billing (next milestone or immediate invoice) and
accrues commission; materials flow into the purchase list.

## Phase 6 — Money ✅
Invoices from the billing schedule (change orders ride on milestones; final sweeps the balance), progress billing,
retainage held and released, online payment (Stripe or test mode) with optional fee pass-through, manual payments,
receivables aging with reminders, job costing by type and task (estimate vs actual), WIP report (cost-to-cost,
over/under billing), commission rules (price or gross profit, on signing or collection, minimum margin) with payout
tracking, QuickBooks Online sync (live or simulated) with a sync log.

## Phase 7 — Close out ✅
Warranty period starts on Warranty stage (length by job type, editable); scheduled check-ins; client issue reporting
from the portal; warranty visits with cost tracked outside job margin; client portal (jobs, designs, daily-log photos,
invoices, issues); owner dashboard (pipeline, backlog in dollars and crew-weeks, cash collected, AR, commissions owed,
warranty cost, gross margin by job type, actual vs estimated).

## Tests
- Unit: 28 tests (`npm test`).
- Browser: `e2e/flow.mjs` (Phases 1–2, 17 checks) and `e2e/full.mjs` (Phases 3–7, 35 checks), both passing on fresh seed.
- Smoke: `scripts/smoke.ts` loads 111 staff pages as all 8 roles and 53 client links; no errors.
- QuickBooks sandbox: not verified here (no Intuit credentials). Simulated mode is covered by the e2e.

## Assumptions to confirm
1. Demo auth (sign-in picker). Real auth is a later swap.
2. One job record from the lead onward (no separate Lead table).
3. Seed densities/coverages are typical published values; prices, markups and burdened rates are placeholders
   (materials 55%, labor 85%, equipment 45%, subs 25%; target margin 40%).
4. Alternates are priced as add-ons on top of base; the client picks at most one per group on the proposal.
5. Uploaded files are stored in Postgres (4 MB each) so the app runs on Vercel; move to object storage for production.
6. Payments run in test mode without Stripe keys; QuickBooks runs simulated without Intuit keys; email goes to an outbox.
7. Card fee pass-through is off by default because surcharging rules vary by state and card network.
8. Default payment schedule: deposit (30%), project start 55% of the rest, substantial completion 35%, final the remainder.
9. Change orders are allowed from Scheduled through Substantially complete.
10. Percent complete for WIP is cost-to-cost; once work is complete the actual cost replaces the estimate.
