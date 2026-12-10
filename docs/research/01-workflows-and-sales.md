# Research: design-build workflow and sales

Sources are public articles; used for insight only. Nothing here is copied UI or copy.

## How a residential design-build job flows
1. **Inquiry and qualification.** Phone or web form. Firms qualify on five topics: need (why they want it),
   budget range, authority (decision-maker present), timeline, and fit (service area, job type, minimum size).
   Location is often the first question because it instantly disqualifies. A good phone screen was credited
   with cutting ~40% of wasted lead time at one firm. Web forms should take under a minute.
   ([NALP: lead qualification](https://blog.landscapeprofessionals.org/business-smarts-establishing-a-strong-lead-qualification-process/))
2. **Paid consultation / design fee.** Many firms charge a non-refundable consultation fee before a designer visits,
   and disclose the later design fee up front. This filters price shoppers. Practitioners say the industry undercharges for design.
3. **Site visit.** Measurements, photos, client wishes, budget range, access, grades, utilities.
4. **Design.** Concept → revisions → approved plan. Hand-off to estimator is where data is re-typed most often.
5. **Estimate and proposal.** Estimates are built from templates/production rates rather than flat $/sq ft
   (see 02-estimating.md). Proposals present options and a payment schedule.
6. **Contract, deposit, schedule, build, invoice, close, warranty.**
   ([NALP: systemized sales process](https://blog.landscapeprofessionals.org/how-i-do-it-creating-a-systemized-sales-process-that-boosts-close-rates/),
   [NALP: stalling points with design-build customers](https://blog.landscapeprofessionals.org/common-stalling-points-and-solutions-for-closing-sales-with-design-build-customers/))

## Implications for Groundwork
- Lead record needs structured qualification fields (budget range, timeline, decision-maker, in-area, job type) and a source.
- Lost reasons are a fixed enum so win/loss can be reported (spec §4).
- Consultation/design fee should be billable before an estimate exists (supports later "Money" phase).
- Close rate was not published in the sources we read. **Assumption:** seed data uses ~35–45% close rate on proposals; make it a computed metric, never a setting.

## Common complaints about existing tools (paraphrased from public reviews)
From [Capterra reviews of a landscape management tool](https://www.capterra.com/p/142064/LMN/reviews/) and related listings:
- Steep learning curve and long onboarding.
- Estimates too rigid: hard to add a quick misc. line; bulk edits missing; wanted $/sq ft inside templates.
- Billing partial scope while tracking contract value, invoiced and remaining needs workarounds.
- Accounting sync is manual batching, not automatic.
- Data does not flow between modules (change an address in one place, it doesn't update elsewhere).
- Crew app confusing (crews see man-hour figures they don't understand); one photo at a time.
- PO numbers typed by hand.

Design responses we will take:
- Allow a free-form "misc" line on any estimate section alongside catalog lines.
- One canonical record per client/property/job; everything references it by ID (no copies of addresses).
- Show crews scope and tasks, not budget hours or cost, by default.
- Auto-number POs, invoices, change orders.
- Contract value / billed / remaining is a first-class derived view (WIP).
