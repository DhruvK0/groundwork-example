import { describe, it, expect } from "vitest";
import { feeCents, wipRow, commissionCents, agingBucket, allocate } from "../src/lib/billing-math";
import { linesTotals, laborHours, type SnapLine } from "../src/lib/contract";
import { validateSelection } from "../src/lib/sell";
import { defaultSchedule } from "../src/lib/billing";

const org = { cardFeeBps: 290, cardFeeFixedCents: 30, achFeeBps: 80, achFeeCapCents: 500 };

describe("payment fees", () => {
  it("card is % plus fixed, ACH is % capped, checks are free", () => {
    expect(feeCents(100000, "CARD", org)).toBe(2930);
    expect(feeCents(10000, "ACH", org)).toBe(80);
    expect(feeCents(1000000, "ACH", org)).toBe(500);
    expect(feeCents(100000, "CHECK", org)).toBe(0);
  });
});

describe("billing schedule", () => {
  it("allocates percentages so parts sum exactly to the contract", () => {
    const parts = allocate(1234567, [3000, 3850, 2450, 700]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1234567);
    expect(parts[0]).toBe(370370);
  });
  it("default schedule totals 100%", () => {
    const s = defaultSchedule(3000);
    expect(s.reduce((a, r) => a + r.bps, 0)).toBe(10000);
    expect(s[0]).toMatchObject({ kind: "DEPOSIT", bps: 3000 });
    expect(s[s.length - 1].kind).toBe("FINAL");
  });
});

describe("WIP (cost-to-cost)", () => {
  it("computes % complete, earned revenue and over/under billing", () => {
    const w = wipRow({ contractCents: 100000_00, estCostCents: 60000_00, costToDateCents: 30000_00, billedCents: 40000_00, collectedCents: 35000_00 });
    expect(w.pctCompleteBps).toBe(5000);
    expect(w.earnedCents).toBe(50000_00);
    expect(w.overUnderCents).toBe(-10000_00); // underbilled
    expect(w.projectedMarginBps).toBe(4000);
    expect(w.costToComplete).toBe(30000_00);
    expect(w.arCents).toBe(5000_00);
  });
  it("caps % complete at 100% when cost overruns", () => {
    expect(wipRow({ contractCents: 1000, estCostCents: 500, costToDateCents: 900, billedCents: 1000, collectedCents: 0 }).pctCompleteBps).toBe(10000);
  });
});

describe("commissions", () => {
  it("pays % of price or gross profit, and nothing under the minimum margin", () => {
    expect(commissionCents({ basis: "PRICE", rateBps: 500, minMarginBps: null }, 2000000, 1200000, 4000)).toBe(100000);
    expect(commissionCents({ basis: "GROSS_PROFIT", rateBps: 1200, minMarginBps: null }, 2000000, 1200000, 4000)).toBe(96000);
    expect(commissionCents({ basis: "PRICE", rateBps: 500, minMarginBps: 3000 }, 2000000, 1600000, 2000)).toBe(0);
  });
});

describe("aging", () => {
  it("buckets by days past due", () => {
    const now = new Date("2026-06-30T12:00:00Z");
    const ago = (d: number) => new Date(+now - d * 86400000);
    expect([ago(-3), ago(5), ago(45), ago(75), ago(120), null].map((d) => agingBucket(d, now))).toEqual(["Current", "1–30", "31–60", "61–90", "90+", "Current"]);
  });
});

describe("change order math", () => {
  const l = (id: string, q: number, cost: number, mk: number, extra: Partial<SnapLine> = {}): SnapLine => ({ id, parentLineId: null, quantity: q, wasteBps: 0, unitCostCents: cost, markupBps: mk, itemId: null, description: id, type: "MATERIAL", unit: "ea", ...extra });
  it("removal lines are credits at the signed price", () => {
    const t = linesTotals([l("add", 10, 1000, 5000), l("remove", -4, 1000, 5000)]);
    expect(t.costCents).toBe(6000);
    expect(t.priceCents).toBe(9000);
  });
  it("counts labor hours only from hour-based labor lines", () => {
    expect(laborHours([l("a", 6, 4000, 8500, { type: "LABOR", unit: "hr" }), l("b", -2, 4000, 8500, { type: "LABOR", unit: "hr" }), l("c", 3, 100, 0, { type: "LABOR", unit: "ls" })])).toBe(4);
  });
});

describe("proposal selection", () => {
  const opts = [{ id: "a", kind: "ALTERNATE", groupKey: "Paver" }, { id: "b", kind: "ALTERNATE", groupKey: "Paver" }, { id: "c", kind: "ADD_ON", groupKey: null }];
  it("allows one alternate per group plus any add-ons", () => {
    expect(validateSelection(opts, ["a", "c"])).toBeNull();
    expect(validateSelection(opts, ["a", "b"])).toMatch(/only one/);
  });
});
