# Research: estimating, assemblies, units and conversions

## How landscape estimators price hardscape
- Flat $/sq ft pricing is fast but wrong: two 400 sq ft jobs (a square patio vs a curved 4' walkway with a soldier course)
  have very different labor and cut waste. Recommended practice is **templates (assemblies) driven by production rates**,
  with per-job adjustments for access, cuts/pattern and edge conditions.
  ([SynkedUP: $/sq ft for hardscapes](https://synkedup.com/square-ft-pricing-for-hardscapes-yay-or-nay))
- Factors to expose as assembly inputs or difficulty multipliers: access, pattern complexity/cuts, edge length, crew size.

## Markup vs margin
- Margin = profit / price. Markup = profit / cost. To hit margin m, markup = m / (1 − m). 35% margin ⇒ 53.8% markup.
- Overhead is recovered in steps: labor burden, then overhead, then profit. Industry overhead commonly quoted 22–25%
  of revenue; net profit target 15–20%. Gross profit is not net profit.
  ([NALP: markup vs margin](https://blog.landscapeprofessionals.org/business-smarts-understanding-the-difference-between-markup-and-margins/))
- **Decision:** Groundwork stores cost and a per-line markup (or target margin), and always *displays* margin.
  The org sets a target gross margin (default 40% for design-build, assumption) and the builder warns below it.
- **Decision:** Labor cost uses a *burdened* hourly rate (wage + taxes/insurance/benefits) set per labor item.

## Conversion facts (US units)
| Material | Rule | Source |
|---|---|---|
| Volume | cu yd = (L ft × W ft × D ft) / 27 = sq ft × depth in / 324 | [SiteOne](https://www.siteone.com/en/articles/landscape-maintenance-hardscapes-ca/calculate-bulk-materials-for-landscape-hardscape_ca) |
| Crushed stone / base | 1.4–1.7 tons per cu yd (we default 1.4 for 3/4" base; vendor-specific override) | SiteOne |
| Base compaction | add 10–20% to loose volume | SiteOne; [Inch Calculator](https://www.inchcalculator.com/paver-base-calculator) |
| Patio base depth | 4–6" compacted (patio), 6–8" (driveway) | same |
| Bedding sand | 1" depth; concrete sand ≈ 1.35 t/cu yd (assumption, typical published value) | Inch Calculator |
| Polymeric sand | 50 lb bag ≈ 75–100 sq ft for tight joints, 30–60 for 1/4–3/8" joints, 8–10 for flagstone | [Inch Calculator poly sand](https://inchcalculator.com/polymeric-sand-calculator) |
| Mulch | depth 2–4"; bag = 2 cu ft; 1 cu yd = 27 cu ft | SiteOne |
| Topsoil | 4–6" lawns, 8–12" beds | SiteOne |
| Pavers | sold by pallet; coverage per pallet is product-specific (assumption: ~100–120 sq ft/pallet for 60mm) | manufacturer data, assumption |
| Wall block | count = face sq ft × blocks per face sq ft (product-specific; e.g. 6"×16" face ⇒ 1.5/sq ft); caps per linear ft | assumption from product geometry |

## The unit engine we need
Conversions are of three kinds:
1. **Fixed** (universal): sq ft ↔ sq yd, cu ft ↔ cu yd, lb ↔ ton.
2. **Dimensional** (need a parameter): area × depth → volume. The depth is an *assembly input*, not an item property.
3. **Item-specific** (material property): cu yd → tons (density), sq ft → pallets (coverage), sq ft → bags (coverage).

So: universal conversions live in a `UnitConversion` table with `itemId = null`; item-specific ones carry `itemId`.
Dimensional conversions happen inside assembly component formulas (e.g. `area * depth_in / 324`).

Purchase quantity = ceil_to_purchase_increment( estimating qty × (1 + waste) × conversion ).
Waste/compaction factor lives on the assembly component (it depends on how it is used: base compaction vs cut waste).
