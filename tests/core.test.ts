import { describe, it, expect } from "vitest";
import { evaluateFormula } from "../src/lib/formula";
import { convert, roundUpToIncrement, UNIVERSAL_CONVERSIONS } from "../src/lib/units";
import { lineTotals, rollupLines, markupForMarginBps, expandAssembly, purchaseList, marginBps } from "../src/lib/estimate-math";
import { validateTransition } from "../src/lib/lifecycle";
import { canSeeCost, canViewJob, hasJobScope } from "../src/lib/permissions";

describe("formula", () => {
  it("evaluates arithmetic with inputs and functions", () => {
    expect(evaluateFormula("area * base_depth / 324", { area: 324, base_depth: 6 })).toBe(6);
    expect(evaluateFormula("ceil(edge / 10) + max(1, 2) * -1", { edge: 21 })).toBe(1);
  });
  it("rejects unknown inputs and code", () => {
    expect(() => evaluateFormula("area * x", { area: 1 })).toThrow(/Unknown input/);
    expect(() => evaluateFormula("process.exit()", {})).toThrow();
  });
});

describe("units", () => {
  const edges = [
    ...UNIVERSAL_CONVERSIONS,
    { itemId: "base", fromUnit: "cuyd", toUnit: "ton", factor: 1.4 },
    { itemId: "poly", fromUnit: "bag", toUnit: "sqft", factor: 60 },
  ];
  it("chains universal and item conversions", () => {
    const r = convert(27, "cuft", "ton", edges, "base");
    expect(r.ok && r.value).toBeCloseTo(1.4);
  });
  it("does not use another item's conversions", () => {
    expect(convert(1, "cuyd", "ton", edges, "sand").ok).toBe(false);
  });
  it("inverts edges", () => {
    const r = convert(300, "sqft", "bag", edges, "poly");
    expect(r.ok && r.value).toBeCloseTo(5);
  });
  it("rounds up to purchase increments without float noise", () => {
    expect(roundUpToIncrement(3.0000000001, 1)).toBe(3);
    expect(roundUpToIncrement(3.2, 0.5)).toBe(3.5);
  });
});

describe("pricing", () => {
  it("markup and margin", () => {
    expect(markupForMarginBps(3500)).toBe(5385);
    expect(marginBps(65, 100)).toBe(3500);
    expect(marginBps(0, 0)).toBeNull();
  });
  it("waste increases cost", () => {
    const t = lineTotals({ quantity: 100, wasteBps: 1000, unitCostCents: 500, markupBps: 5000 });
    expect(t.costCents).toBe(55000);
    expect(t.priceCents).toBe(82500);
  });
  it("parent lines roll up children", () => {
    const r = rollupLines([
      { id: "p", quantity: 1, wasteBps: 0, unitCostCents: 99999, markupBps: 0 },
      { id: "a", parentLineId: "p", quantity: 2, wasteBps: 0, unitCostCents: 100, markupBps: 10000 },
      { id: "b", parentLineId: "p", quantity: 1, wasteBps: 0, unitCostCents: 300, markupBps: 0 },
    ]);
    expect(r.get("p")).toMatchObject({ costCents: 500, priceCents: 700 });
  });
});

describe("acceptance test 2: paver patio sq ft → purchase list", () => {
  // 400 sq ft patio, 6" base, 1" bedding sand, 60 lf edge
  const assembly = {
    inputs: [{ key: "area", defaultValue: 0 }, { key: "base_depth", defaultValue: 6 }, { key: "edge", defaultValue: 0 }],
    components: [
      { itemId: "base", qtyFormula: "area * base_depth / 324", wasteBps: 2000, sort: 1, item: { name: "3/4in base", type: "MATERIAL", estUnit: "cuyd", unitCostCents: 4500, markupBps: 3500 } },
      { itemId: "sand", qtyFormula: "area * 1 / 324", wasteBps: 1000, sort: 2, item: { name: "Bedding sand", type: "MATERIAL", estUnit: "cuyd", unitCostCents: 5000, markupBps: 3500 } },
      { itemId: "paver", qtyFormula: "area", wasteBps: 800, sort: 3, item: { name: "Paver", type: "MATERIAL", estUnit: "sqft", unitCostCents: 450, markupBps: 3500 } },
      { itemId: "poly", qtyFormula: "area", wasteBps: 0, sort: 4, item: { name: "Poly sand", type: "MATERIAL", estUnit: "sqft", unitCostCents: 60, markupBps: 3500 } },
    ],
  };
  const lines = expandAssembly(assembly, { area: 400, edge: 60 });
  const edges = [
    ...UNIVERSAL_CONVERSIONS,
    { itemId: "base", fromUnit: "cuyd", toUnit: "ton", factor: 1.4 },
    { itemId: "sand", fromUnit: "cuyd", toUnit: "ton", factor: 1.35 },
    { itemId: "paver", fromUnit: "pallet", toUnit: "sqft", factor: 110 },
    { itemId: "poly", fromUnit: "bag", toUnit: "sqft", factor: 60 },
  ];
  const meta: Record<string, { pu: string; inc: number }> = { base: { pu: "ton", inc: 0.5 }, sand: { pu: "ton", inc: 0.5 }, paver: { pu: "pallet", inc: 1 }, poly: { pu: "bag", inc: 1 } };
  const rows = purchaseList(lines.map((l, i) => ({
    lineId: String(i), itemId: l.itemId, itemName: l.description, quantity: l.quantity, unit: l.unit, wasteBps: l.wasteBps,
    purchaseUnit: meta[l.itemId].pu, purchaseIncrement: meta[l.itemId].inc, vendorName: "V", vendorUnitCostCents: 100,
  })), edges);
  const by = Object.fromEntries(rows.map((r) => [r.itemId, r]));
  it("base: 400 sqft × 6in = 7.41 cuyd, +20% compaction = 8.89 cuyd × 1.4 = 12.44 t → 12.5 t", () => {
    expect(by.base.exact).toBeCloseTo(12.4444, 3);
    expect(by.base.purchaseQuantity).toBe(12.5);
  });
  it("sand: 1.235 cuyd +10% × 1.35 = 1.83 t → 2 t", () => {
    expect(by.sand.purchaseQuantity).toBe(2);
  });
  it("pavers: 432 sqft with 8% cut waste → 3.93 → 4 pallets", () => {
    expect(by.paver.purchaseQuantity).toBe(4);
  });
  it("poly sand: 400 / 60 = 6.67 → 7 bags", () => {
    expect(by.poly.purchaseQuantity).toBe(7);
  });
});

describe("lifecycle", () => {
  it("requires a lost reason", () => {
    expect(validateTransition({ from: "PROPOSAL_SENT", to: "LOST" })).toMatch(/reason/);
    expect(validateTransition({ from: "PROPOSAL_SENT", to: "LOST", lostReason: "PRICE" })).toBeNull();
  });
  it("blocks illegal jumps", () => {
    expect(validateTransition({ from: "LEAD", to: "IN_PROGRESS" })).toMatch(/Can't move/);
  });
  it("backward moves need a reason", () => {
    expect(validateTransition({ from: "ESTIMATE", to: "DESIGN" })).toMatch(/reason/);
  });
});

describe("permissions (acceptance test 7 core)", () => {
  const guest = { id: "g", role: "GUEST" as const, grants: [{ jobId: "j1", scopes: ["VIEW_SCOPE", "UPLOAD_FILES"] as ("VIEW_SCOPE" | "UPLOAD_FILES")[], revokedAt: null }] };
  it("guest sees only granted job and no cost", () => {
    expect(canViewJob(guest, "j1")).toBe(true);
    expect(canViewJob(guest, "j2")).toBe(false);
    expect(canSeeCost(guest)).toBe(false);
    expect(hasJobScope(guest, "j1", "UPLOAD_FILES")).toBe(true);
    expect(hasJobScope(guest, "j1", "COMMENT")).toBe(false);
  });
  it("revoked grant loses access", () => {
    expect(canViewJob({ ...guest, grants: [{ ...guest.grants[0], revokedAt: new Date() }] }, "j1")).toBe(false);
  });
});
