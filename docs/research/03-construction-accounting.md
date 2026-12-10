# Research: construction accounting basics

## WIP schedule (percentage-of-completion, cost-to-cost)
Columns per open job ([Beancount WIP guide](https://beancount.io/blog/2026/05/17/construction-wip-schedule-percentage-of-completion-earned-revenue-over-under-billing-surety-bonding-guide.md),
[CMAA WIP schedules PDF](https://www.cmaanet.org/sites/default/files/resource/WIP%20Schedules.pdf)):
- Contract value = baseline + approved change orders
- Estimated total cost (current forecast)
- Cost to date
- % complete = cost to date / estimated total cost
- Earned revenue = % complete × contract value
- Billed to date
- Over/(under) billing = billed to date − earned revenue. Positive = overbilled (liability), negative = underbilled (asset).
- Projected gross profit = contract value − estimated total cost

Worked example: $1.0M contract, $800K est. cost, $400K cost to date, $350K billed ⇒ 50% complete, $500K earned, **$150K underbilled**.
Overbilling is not profit; it's an advance to be worked off.

## Progress billing and retainage
- Residential design-build usually bills deposit + milestones; % complete progress billing is less common but needed for big jobs.
- Retainage (holding back e.g. 5–10% of each progress bill until completion) is rare in residential but must be supported:
  invoice line `retainageHeld`, released on final invoice. Retainage receivable is not available cash.

## Implications
- Money as integer cents everywhere; % stored as basis points or decimals.
- WIP must be derived from: current contract (baseline + approved COs), latest estimated cost (estimate cost + CO cost deltas),
  cost entries (time × burdened rate, material receipts, subs, equipment), invoices.
- Estimated cost changes should be logged (forecast changes drive fade/gain analysis).
