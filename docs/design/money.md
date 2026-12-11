# Design note: Money (Phase 6) — billing, invoices, payments, AR, WIP, job costing, commissions

## Decisions
- **Billing schedule** is created from the signed proposal's payment schedule: items of kind DEPOSIT / MILESTONE (trigger stage) / PROGRESS / FINAL / CHANGE_ORDER, each a % of contract or fixed amount.
- **Invoices** are generated from schedule items (+ CO items riding along) or as progress bills (% complete × current contract − billed to date). Retainage % optional per job (held on each invoice, released on final).
- **Payments**: card/ACH via Stripe (or test simulator) and manual check/cash. Pass-through fee optional (org setting).
- **AR aging** buckets: current, 1–30, 31–60, 61–90, 90+. Reminders go to an outbox (real email provider is a later swap).
- **WIP report** per open contracted job (cost-to-cost): contract value, est. total cost, cost to date, % complete, earned revenue, billed, collected, over/(under) billing, projected GP. Formulas in docs/research/03.
- **Job costing**: actual cost entries by type (labor from time × burdened rate, material receipts, equipment, subs) vs estimated (baseline + COs), by type and by task/section.
- **Commissions**: rules per salesperson: basis PRICE or GROSS_PROFIT, rate, optional minimum margin, trigger ON_SIGNING or ON_COLLECTION. Accruals are created automatically (signing, CO approval, payment) and are a liability until marked paid.
