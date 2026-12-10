# Design note: Catalog, units, assemblies and estimate builder (Phase 2)

## User and job-to-be-done
The estimator turns an approved design into a price the owner trusts, fast, without a spreadsheet, and the
same numbers later drive purchasing, scheduling and change orders.

## Decisions
1. **Catalog item** = one thing you pay for: type (MATERIAL, LABOR, EQUIPMENT, SUB, OTHER), estimating unit,
   purchasing unit, purchase increment (e.g. full bags), default unit cost (in estimating unit), default markup,
   preferred vendor. Labor cost is the *burdened* hourly rate.
2. **Unit engine** (`src/lib/units.ts`) converts using a graph of conversions: universal ones (`itemId` null) plus
   item-specific ones (density, coverage). It finds a path by BFS so `cu yd → ton → bag` chains work.
   Dimensional conversions (area × depth → volume) are done in assembly formulas because depth is a per-job input.
3. **Vendor pricing:** many `VendorPrice` rows per item (vendor, unit, cost, effective date). The latest price per vendor is current;
   older rows are the history. The item's preferred vendor's latest price, converted to the estimating unit, is the default cost.
4. **Assemblies** have named numeric inputs (e.g. `area` sq ft, `base_depth` in, `edge` lf, `access` factor) with defaults,
   and components: item + quantity formula + waste factor. Formulas are a tiny safe expression language
   (numbers, inputs, + − × ÷, parentheses, `ceil`, `min`, `max`, `round`); no `eval`.
5. **Estimate structure:** Estimate → Sections (areas like "Back patio") → Lines. An assembly line stores its inputs and
   *materializes* child item lines. Children can be edited (qty/cost override) and are re-generated if inputs change.
   Free-form lines are allowed (complaint from reviews: "can't add a misc line").
6. **Pricing math:** price = cost × (1 + markup). Margin always shown. Line, section, option and job totals are computed
   in one pure function (`src/lib/estimate-math.ts`) and never stored, except a snapshot total when an estimate is locked.
   Target margin comes from org settings; anything under it shows a warning, per line and in total.
7. **Options:** an `EstimateOption` is either an ALTERNATE inside a group (good/better/best, pick one) or an ADD_ON (optional).
   A section belongs to the base scope (no option) or to one option. Totals show base, and base + each option.
8. **Purchase list:** for every material line, qty × (1 + waste) → purchasing unit via the unit engine → round up to the
   purchase increment → grouped by preferred vendor with current vendor cost.
9. **Estimates are versioned:** a job can have several estimates; one is marked primary. Locked estimates can't be edited
   (used by proposals in Phase 3).

## States
Estimate: DRAFT → LOCKED (on proposal send) ; can be duplicated to a new DRAFT.

## Edge cases
- No conversion path: purchase list shows the line in estimating units with a "no conversion" flag instead of guessing.
- Zero cost lines (client-supplied material): margin math must not divide by zero.
- Negative lines (credits/discounts) allowed.
- Rounding: money in integer cents; quantities as Decimal(14,4); rounding only on display and purchase increments.

## Assumptions (flag for Dhruv)
- Material densities and coverages in seed data are typical published values, not any supplier's numbers.
- Default target gross margin 40% and default markups by type (materials 55%, labor 85%, equipment 45%, subs 25%)
  are placeholders for the demo firm.
- Plan takeoff is manual entry in v1 (per spec).
