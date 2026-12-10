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

## Acceptance tests touched so far
- **#2 (paver patio sq ft → tons/pallets/bags with waste):** passing, in unit tests and the browser e2e.
- **#7 (guest designer uploads to one job, sees no other job or cost):** passing in the browser e2e.
- #1 is partly there (lead → estimate with no re-typing); proposal, e-sign and deposit are Phase 3.

## Assumptions to confirm
1. Demo auth (sign-in picker). Real auth is a later swap.
2. One job record from the lead onward (no separate Lead table).
3. Seed densities/coverages are typical published values; prices and markups are placeholders
   (materials 55%, labor 85%, equipment 45%, subs 25%; target margin 40%).
4. Alternates are priced as add-ons on top of base; a true "replace base section" alternate needs the proposal flow (Phase 3) to decide what the client sees.
5. Crews are CREW-role users for now; Crew/CrewMember entities arrive with scheduling (Phase 4).
6. Files stored on local disk; swap for S3/Supabase storage before deploying.
