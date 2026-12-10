// Pure pricing math. Money in integer cents; percentages in basis points (1% = 100 bps).
import { evaluateFormula } from "./formula";
import { convert, roundUpToIncrement, type ConversionEdge } from "./units";

export type LineLike = {
  id: string;
  parentLineId?: string | null;
  quantity: number;
  wasteBps: number;
  unitCostCents: number;
  markupBps: number;
};

export type Totals = { costCents: number; priceCents: number; profitCents: number; marginBps: number | null };

export const ZERO: Totals = { costCents: 0, priceCents: 0, profitCents: 0, marginBps: null };

export function marginBps(costCents: number, priceCents: number): number | null {
  if (priceCents === 0) return null; // undefined margin, not 0% or infinity
  return Math.round(((priceCents - costCents) / priceCents) * 10000);
}

export function markupForMarginBps(targetMarginBps: number): number {
  // markup = m / (1 - m)
  const m = targetMarginBps / 10000;
  if (m >= 1) throw new Error("Margin must be under 100%");
  return Math.round((m / (1 - m)) * 10000);
}

/** Totals for a single leaf line. Waste increases the quantity you pay for. */
export function lineTotals(l: Pick<LineLike, "quantity" | "wasteBps" | "unitCostCents" | "markupBps">): Totals {
  const costCents = Math.round(l.quantity * (1 + l.wasteBps / 10000) * l.unitCostCents);
  const priceCents = Math.round(costCents * (1 + l.markupBps / 10000));
  return { costCents, priceCents, profitCents: priceCents - costCents, marginBps: marginBps(costCents, priceCents) };
}

export function sum(ts: Totals[]): Totals {
  const costCents = ts.reduce((a, t) => a + t.costCents, 0);
  const priceCents = ts.reduce((a, t) => a + t.priceCents, 0);
  return { costCents, priceCents, profitCents: priceCents - costCents, marginBps: marginBps(costCents, priceCents) };
}

/** Totals per line id. A parent (assembly) line's totals are the sum of its children; it has no cost of its own. */
export function rollupLines(lines: LineLike[]): Map<string, Totals> {
  const kids = new Map<string, LineLike[]>();
  for (const l of lines) if (l.parentLineId) {
    if (!kids.has(l.parentLineId)) kids.set(l.parentLineId, []);
    kids.get(l.parentLineId)!.push(l);
  }
  const out = new Map<string, Totals>();
  const calc = (l: LineLike): Totals => {
    if (out.has(l.id)) return out.get(l.id)!;
    const ch = kids.get(l.id);
    const t = ch && ch.length ? sum(ch.map(calc)) : lineTotals(l);
    out.set(l.id, t);
    return t;
  };
  lines.forEach(calc);
  return out;
}

export type SectionLike = { id: string; optionId: string | null; lines: LineLike[] };
export type OptionLike = { id: string; name: string; kind: "ALTERNATE" | "ADD_ON"; groupKey: string | null };

export function estimateTotals(sections: SectionLike[], options: OptionLike[]) {
  const sectionTotals = new Map<string, Totals>();
  const lineTotalsMap = new Map<string, Totals>();
  for (const s of sections) {
    const r = rollupLines(s.lines);
    r.forEach((v, k) => lineTotalsMap.set(k, v));
    sectionTotals.set(s.id, sum(s.lines.filter((l) => !l.parentLineId).map((l) => r.get(l.id)!)));
  }
  const base = sum(sections.filter((s) => !s.optionId).map((s) => sectionTotals.get(s.id)!));
  const optionTotals = new Map<string, Totals>();
  for (const o of options) optionTotals.set(o.id, sum(sections.filter((s) => s.optionId === o.id).map((s) => sectionTotals.get(s.id)!)));
  return { base, sectionTotals, lineTotals: lineTotalsMap, optionTotals };
}

/** Total for a chosen set of options (one alternate per group + any add-ons). */
export function selectionTotal(base: Totals, optionTotals: Map<string, Totals>, chosen: string[]): Totals {
  return sum([base, ...chosen.map((id) => optionTotals.get(id) ?? ZERO)]);
}

// ── Assembly expansion ──
export type AssemblyDef = {
  inputs: { key: string; defaultValue: number }[];
  components: {
    itemId: string; qtyFormula: string; wasteBps: number; sort: number;
    item: { name: string; type: string; estUnit: string; unitCostCents: number; markupBps: number };
  }[];
};

export type LineDraft = {
  itemId: string; description: string; type: string; quantity: number; unit: string;
  wasteBps: number; unitCostCents: number; markupBps: number; sort: number;
};

export function expandAssembly(a: AssemblyDef, values: Record<string, number>): LineDraft[] {
  const vars: Record<string, number> = {};
  for (const i of a.inputs) vars[i.key] = values[i.key] ?? i.defaultValue;
  return [...a.components].sort((x, y) => x.sort - y.sort).map((c) => ({
    itemId: c.itemId,
    description: c.item.name,
    type: c.item.type,
    quantity: round4(Math.max(0, evaluateFormula(c.qtyFormula, vars))),
    unit: c.item.estUnit,
    wasteBps: c.wasteBps,
    unitCostCents: c.item.unitCostCents,
    markupBps: c.item.markupBps,
    sort: c.sort,
  }));
}

export const round4 = (n: number) => Math.round(n * 10000) / 10000;

// ── Purchase list ──
export type PurchaseInput = {
  lineId: string;
  itemId: string;
  itemName: string;
  quantity: number; // in line unit (normally item estUnit)
  unit: string;
  wasteBps: number;
  purchaseUnit: string;
  purchaseIncrement: number;
  vendorName: string | null;
  vendorUnitCostCents: number | null; // per purchase unit
};

export type PurchaseRow = {
  itemId: string; itemName: string; vendorName: string;
  estQuantity: number; estUnit: string; withWaste: number;
  purchaseQuantity: number | null; purchaseUnit: string;
  exact: number | null; costCents: number | null; problem?: string;
};

export function purchaseList(lines: PurchaseInput[], edges: ConversionEdge[]): PurchaseRow[] {
  // aggregate by item+unit first, so rounding happens once per item, not per line
  const agg = new Map<string, PurchaseInput & { withWaste: number }>();
  for (const l of lines) {
    const k = `${l.itemId}|${l.unit}`;
    const withWaste = l.quantity * (1 + l.wasteBps / 10000);
    const prev = agg.get(k);
    if (prev) { prev.quantity += l.quantity; prev.withWaste += withWaste; }
    else agg.set(k, { ...l, withWaste });
  }
  const rows: PurchaseRow[] = [];
  for (const a of agg.values()) {
    const c = convert(a.withWaste, a.unit, a.purchaseUnit, edges, a.itemId);
    const base = {
      itemId: a.itemId, itemName: a.itemName, vendorName: a.vendorName ?? "No preferred vendor",
      estQuantity: round4(a.quantity), estUnit: a.unit, withWaste: round4(a.withWaste), purchaseUnit: a.purchaseUnit,
    };
    if (!c.ok) { rows.push({ ...base, purchaseQuantity: null, exact: null, costCents: null, problem: c.reason }); continue; }
    const q = roundUpToIncrement(c.value, a.purchaseIncrement);
    rows.push({ ...base, exact: round4(c.value), purchaseQuantity: round4(q), costCents: a.vendorUnitCostCents == null ? null : Math.round(q * a.vendorUnitCostCents) });
  }
  return rows.sort((x, y) => x.vendorName.localeCompare(y.vendorName) || x.itemName.localeCompare(y.itemName));
}
