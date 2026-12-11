# Design note: Sell (Phase 3) — pipeline, site visits, design, proposals, e-sign, deposit

**Users:** salesperson, designer (staff or guest), client. **Job:** turn a qualified lead into a signed contract and paid deposit without re-typing.

## Decisions
- **Pipeline board** = jobs in sales stages as columns, card shows value (primary estimate price, else budget high) and age in stage; overdue follow-ups flagged. Follow-ups are their own records (due date, owner, done).
- **Web lead form** (`/f/<org>`): public, under a minute (name, email, phone, address, what they want, budget range). Creates client + property + job with source WEB_FORM in one step. CSV import for bulk.
- **Site visit**: scheduled/completed, checklist (fixed list: access, utilities/locates, drainage, grades, sun, HOA), measurements as named rows (label, value, unit), client wishes, budget notes. Photos are job attachments.
- **Design board**: DesignTask with BRIEF → CONCEPT → REVISIONS → APPROVED. Files are versioned attachments linked to a task. Clients comment through their portal link.
- **Handoff:** the designer records the takeoff on the task (areas: name + assembly + inputs). Approving the design creates the estimate with those sections and assembly lines. That is the "no re-typing" step.
- **Proposal** is generated from a locked estimate: narrative per section (scope note), design images, options, price, payment schedule (deposit %, milestones), terms. Client opens a tokenized link, picks options (one per alternate group), consents, signs typed/drawn, and pays the deposit in the same flow.
- **Signing locks a ContractBaseline**: immutable snapshot of selected scope + price + cost + payment schedule, with a document hash. Job moves to WON then CONTRACTED once deposit is paid.
- **Deposit payment**: Stripe Checkout when `STRIPE_SECRET_KEY` is set; otherwise a clearly-labeled test-mode simulator records the payment the same way.

## Edge cases
- Client opens an old proposal after a new one was sent → old one shows "superseded".
- Estimate edited after proposal sent → impossible; estimate is locked. New estimate version → new proposal.
- Client signs but doesn't pay → job WON, deposit invoice open, follow-up created.
- Alternates: client must pick exactly one per group; add-ons optional.
