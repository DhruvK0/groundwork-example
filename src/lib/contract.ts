// Contract = signed baseline + approved change orders. Always derived, never hand-edited.
import { Prisma, type PrismaClient } from "@prisma/client";
import { rollupLines, sum, purchaseList, type LineLike, type Totals, type PurchaseInput } from "./estimate-math";
import { convert, UNIVERSAL_CONVERSIONS } from "./units";
import { conversionEdges, currentVendorPrices } from "./services";

type Db = PrismaClient | Prisma.TransactionClient;

export type SnapLine = LineLike & {
  itemId: string | null; assemblyId?: string | null; description: string; type: string; unit: string;
};
export type SnapSection = { name: string; scopeNote: string | null; optionName: string | null; lines: SnapLine[] };
export type Snapshot = { estimateName: string; sections: SnapSection[] };

export function linesTotals(lines: LineLike[]): Totals {
  const r = rollupLines(lines);
  return sum(lines.filter((l) => !l.parentLineId).map((l) => r.get(l.id)!));
}

export function laborHours(lines: SnapLine[]): number {
  return lines.filter((l) => l.type === "LABOR" && l.unit === "hr").reduce((a, l) => a + l.quantity, 0);
}

export const coLineLike = (l: { id: string; parentLineId: string | null; quantity: Prisma.Decimal | number; wasteBps: number; unitCostCents: number; markupBps: number; itemId: string | null; assemblyId: string | null; description: string; type: string; unit: string }): SnapLine => ({
  id: l.id, parentLineId: l.parentLineId, quantity: Number(l.quantity), wasteBps: l.wasteBps, unitCostCents: l.unitCostCents, markupBps: l.markupBps,
  itemId: l.itemId, assemblyId: l.assemblyId, description: l.description, type: l.type, unit: l.unit,
});

export async function currentContract(db: Db, jobId: string) {
  const baseline = await db.contractBaseline.findUnique({ where: { jobId } });
  const cos = await db.changeOrder.findMany({ where: { jobId }, include: { lines: true }, orderBy: { number: "asc" } });
  const coT = cos.map((co) => ({ co, totals: linesTotals(co.lines.map(coLineLike)), hours: laborHours(co.lines.map(coLineLike)) }));
  const approved = coT.filter((c) => c.co.status === "APPROVED");
  const coPrice = approved.reduce((a, c) => a + c.totals.priceCents, 0);
  const coCost = approved.reduce((a, c) => a + c.totals.costCents, 0);
  const baseValue = baseline?.contractValueCents ?? 0;
  const baseCost = baseline?.costCents ?? 0;
  const value = baseValue + coPrice;
  const estCost = baseCost + coCost;
  return {
    baseline, changeOrders: coT,
    baseValueCents: baseValue, coValueCents: coPrice, valueCents: value,
    baseCostCents: baseCost, coCostCents: coCost, estCostCents: estCost,
    laborHours: Number(baseline?.laborHours ?? 0) + approved.reduce((a, c) => a + c.hours, 0),
    estMarginBps: value ? Math.round(((value - estCost) / value) * 10000) : null,
  };
}

/** All material lines in the current contract (baseline snapshot + approved COs). */
export async function contractMaterialLines(db: Db, jobId: string) {
  const c = await currentContract(db, jobId);
  const snap = (c.baseline?.snapshot ?? { sections: [] }) as unknown as Snapshot;
  const lines: SnapLine[] = snap.sections.flatMap((s) => s.lines);
  for (const { co } of c.changeOrders.filter((x) => x.co.status === "APPROVED")) lines.push(...co.lines.map(coLineLike));
  return lines.filter((l) => l.type === "MATERIAL" && l.itemId);
}

/** Purchase list for the current contract, minus what is already on purchase orders. */
export async function contractPurchaseList(db: Db, jobId: string) {
  const lines = await contractMaterialLines(db, jobId);
  const edges = [...UNIVERSAL_CONVERSIONS, ...(await conversionEdges(db))];
  const items = await db.catalogItem.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.itemId!))] } } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const inputs: PurchaseInput[] = [];
  const vendorIds = new Map<string, string | null>();
  for (const l of lines) {
    const it = byId.get(l.itemId!)!;
    let vendorName: string | null = null;
    let vendorUnitCostCents: number | null = null;
    if (it.preferredVendorId) {
      const p = (await currentVendorPrices(db, it.id)).find((v) => v.vendorId === it.preferredVendorId);
      vendorName = p?.vendor.name ?? null;
      if (p) { const r = convert(1, it.purchaseUnit, p.unit, edges, it.id); vendorUnitCostCents = r.ok ? Math.round(p.costCents * r.value) : null; }
    }
    vendorIds.set(it.id, it.preferredVendorId);
    inputs.push({ lineId: l.id, itemId: it.id, itemName: it.name, quantity: l.quantity, unit: l.unit, wasteBps: l.wasteBps, purchaseUnit: it.purchaseUnit, purchaseIncrement: Number(it.purchaseIncrement), vendorName, vendorUnitCostCents });
  }
  const rows = purchaseList(inputs, edges);
  const ordered = await db.purchaseOrderLine.findMany({ where: { po: { jobId, status: { not: "CANCELLED" } } } });
  const orderedBy = new Map<string, number>();
  for (const o of ordered) if (o.itemId) orderedBy.set(`${o.itemId}|${o.unit}`, (orderedBy.get(`${o.itemId}|${o.unit}`) ?? 0) + Number(o.quantity));
  return rows.map((r) => {
    const already = orderedBy.get(`${r.itemId}|${r.purchaseUnit}`) ?? 0;
    const remaining = r.purchaseQuantity == null ? null : Math.max(0, Math.round((r.purchaseQuantity - already) * 10000) / 10000);
    return { ...r, vendorId: vendorIds.get(r.itemId) ?? null, orderedQuantity: already, remainingQuantity: remaining, unitCostCents: r.purchaseQuantity && r.costCents != null ? Math.round(r.costCents / r.purchaseQuantity) : null };
  });
}
