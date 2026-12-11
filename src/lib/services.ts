// Server-side domain services shared by UI actions and the seed script.
import { Prisma, type PrismaClient } from "@prisma/client";
import { audit } from "./audit";
import { validateTransition, type Stage, type LostReason } from "./lifecycle";
import { expandAssembly, estimateTotals, purchaseList, type PurchaseInput } from "./estimate-math";
import { convert, UNIVERSAL_CONVERSIONS, type ConversionEdge } from "./units";

type Db = PrismaClient | Prisma.TransactionClient;
const D = (n: number) => new Prisma.Decimal(n);
const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? 0 : Number(d));

// ───────── Jobs ─────────
export async function createJob(db: PrismaClient, actor: { id: string; orgId: string }, data: Omit<Prisma.JobUncheckedCreateInput, "orgId" | "number" | "stage">) {
  return db.$transaction(async (tx) => {
    const last = await tx.job.aggregate({ where: { orgId: actor.orgId }, _max: { number: true } });
    const job = await tx.job.create({ data: { ...data, orgId: actor.orgId, number: (last._max.number ?? 1000) + 1, stage: "LEAD" } });
    await tx.jobStageEvent.create({ data: { jobId: job.id, fromStage: null, toStage: "LEAD", actorId: actor.id, reason: "Created" } });
    await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "Job", entityId: job.id, jobId: job.id, action: "create", data: { name: job.name, source: job.source } });
    return job;
  });
}

export type TransitionOpts = { reason?: string | null; lostReason?: LostReason | null; at?: Date };
type Hook = (tx: Prisma.TransactionClient, job: { id: string; orgId: string; jobType: string }, from: Stage, to: Stage, at: Date) => Promise<void>;
const stageHooks: Hook[] = [];
/** Modules register side effects of stage changes (e.g. warranty start) here. */
export function onStageChange(h: Hook) { stageHooks.push(h); }

export async function transitionJobTx(tx: Prisma.TransactionClient, actor: { id: string; orgId: string }, jobId: string, to: Stage, opts: TransitionOpts = {}) {
  const job = await tx.job.findFirstOrThrow({ where: { id: jobId, orgId: actor.orgId } });
  const err = validateTransition({ from: job.stage, to, reason: opts.reason, lostReason: opts.lostReason });
  if (err) throw new Error(err);
  const updated = await tx.job.update({
    where: { id: jobId },
    data: {
      stage: to,
      lostReason: to === "LOST" ? opts.lostReason! : job.stage === "LOST" ? null : job.lostReason,
      lostNote: to === "LOST" ? opts.reason ?? null : job.stage === "LOST" ? null : job.lostNote,
    },
  });
  await tx.jobStageEvent.create({ data: { jobId, fromStage: job.stage, toStage: to, actorId: actor.id, reason: opts.reason ?? (opts.lostReason ? `Lost: ${opts.lostReason}` : null), at: opts.at } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "Job", entityId: jobId, jobId, action: "stage", data: { from: job.stage, to, reason: opts.reason, lostReason: opts.lostReason } });
  for (const h of stageHooks) await h(tx, job, job.stage, to, opts.at ?? new Date());
  return updated;
}

export async function transitionJob(db: PrismaClient, actor: { id: string; orgId: string }, jobId: string, to: Stage, opts: TransitionOpts = {}) {
  return db.$transaction((tx) => transitionJobTx(tx, actor, jobId, to, opts), { timeout: 20000 });
}

/** Who acts when the client or the system triggers a change: the salesperson, else an owner. */
export async function systemActor(db: Db, jobId: string) {
  const job = await db.job.findUniqueOrThrow({ where: { id: jobId } });
  if (job.salespersonId) return { id: job.salespersonId, orgId: job.orgId };
  const owner = await db.user.findFirstOrThrow({ where: { orgId: job.orgId, role: "OWNER" } });
  return { id: owner.id, orgId: job.orgId };
}

// ───────── Catalog / vendor pricing ─────────
export async function conversionEdges(db: Db): Promise<ConversionEdge[]> {
  const rows = await db.unitConversion.findMany();
  return rows.map((r) => ({ fromUnit: r.fromUnit, toUnit: r.toUnit, factor: Number(r.factor), itemId: r.itemId }));
}

/** Latest price per vendor for an item. */
export async function currentVendorPrices(db: Db, itemId: string) {
  const all = await db.vendorPrice.findMany({ where: { itemId }, orderBy: { effectiveAt: "desc" }, include: { vendor: true } });
  const seen = new Set<string>();
  return all.filter((p) => (seen.has(p.vendorId) ? false : (seen.add(p.vendorId), true)));
}

/** Convert a vendor price (per `unit`) into cost per the item's estimating unit. */
export function costPerEstUnit(priceCents: number, priceUnit: string, estUnit: string, edges: ConversionEdge[], itemId: string): number | null {
  // how many priceUnits in one estUnit?
  const r = convert(1, estUnit, priceUnit, edges, itemId);
  return r.ok ? Math.round(priceCents * r.value) : null;
}

// ───────── Estimates ─────────
export async function addAssemblyLine(db: Db, ctx: { orgId: string; actorId: string | null; jobId: string }, sectionId: string, assemblyId: string, inputs: Record<string, number>, sort = 0) {
  const a = await db.assembly.findUniqueOrThrow({ where: { id: assemblyId }, include: { inputs: true, components: { include: { item: true } } } });
  const vals: Record<string, number> = {};
  for (const i of a.inputs) vals[i.key] = inputs[i.key] ?? Number(i.defaultValue);
  const primary = a.inputs.sort((x, y) => x.sort - y.sort)[0];
  const parent = await db.estimateLine.create({
    data: { sectionId, assemblyId, inputs: vals, description: a.name, type: "OTHER", quantity: D(primary ? vals[primary.key] : 1), unit: a.primaryUnit, sort },
  });
  await materializeChildren(db, parent.id, a, vals);
  await audit(db, { orgId: ctx.orgId, actorId: ctx.actorId, entity: "EstimateLine", entityId: parent.id, jobId: ctx.jobId, action: "add_assembly", data: { assembly: a.name, inputs: vals } });
  return parent;
}

type AssemblyFull = Prisma.AssemblyGetPayload<{ include: { inputs: true; components: { include: { item: true } } } }>;

async function materializeChildren(db: Db, parentId: string, a: AssemblyFull, vals: Record<string, number>) {
  const drafts = expandAssembly(
    { inputs: a.inputs.map((i) => ({ key: i.key, defaultValue: Number(i.defaultValue) })), components: a.components },
    vals,
  );
  const parent = await db.estimateLine.findUniqueOrThrow({ where: { id: parentId } });
  await db.estimateLine.createMany({
    data: drafts.map((d) => ({
      sectionId: parent.sectionId, parentLineId: parentId, itemId: d.itemId, description: d.description, type: d.type as never,
      quantity: D(d.quantity), unit: d.unit, wasteBps: d.wasteBps, unitCostCents: d.unitCostCents, markupBps: d.markupBps, sort: d.sort,
    })),
  });
}

/** Change assembly inputs: regenerate children (manual child edits are replaced; that is logged). */
export async function updateAssemblyInputs(db: Db, ctx: { orgId: string; actorId: string | null; jobId: string }, lineId: string, inputs: Record<string, number>) {
  const line = await db.estimateLine.findUniqueOrThrow({ where: { id: lineId } });
  if (!line.assemblyId) throw new Error("Not an assembly line");
  const a = await db.assembly.findUniqueOrThrow({ where: { id: line.assemblyId }, include: { inputs: true, components: { include: { item: true } } } });
  const vals: Record<string, number> = {};
  for (const i of a.inputs) vals[i.key] = inputs[i.key] ?? Number(i.defaultValue);
  const primary = a.inputs.sort((x, y) => x.sort - y.sort)[0];
  await db.estimateLine.deleteMany({ where: { parentLineId: lineId } });
  await db.estimateLine.update({ where: { id: lineId }, data: { inputs: vals, quantity: D(primary ? vals[primary.key] : 1) } });
  await materializeChildren(db, lineId, a, vals);
  await audit(db, { orgId: ctx.orgId, actorId: ctx.actorId, entity: "EstimateLine", entityId: lineId, jobId: ctx.jobId, action: "update_inputs", data: { before: line.inputs, after: vals } });
}

export async function addItemLine(db: Db, ctx: { orgId: string; actorId: string | null; jobId: string }, sectionId: string, itemId: string, quantity: number, sort = 0) {
  const it = await db.catalogItem.findUniqueOrThrow({ where: { id: itemId } });
  const line = await db.estimateLine.create({
    data: { sectionId, itemId, description: it.name, type: it.type, quantity: D(quantity), unit: it.estUnit, unitCostCents: it.unitCostCents, markupBps: it.markupBps, sort },
  });
  await audit(db, { orgId: ctx.orgId, actorId: ctx.actorId, entity: "EstimateLine", entityId: line.id, jobId: ctx.jobId, action: "add_item", data: { item: it.name, quantity } });
  return line;
}

export async function loadEstimate(db: Db, estimateId: string) {
  const est = await db.estimate.findUniqueOrThrow({
    where: { id: estimateId },
    include: {
      job: { include: { client: true, property: true, org: true } },
      options: { orderBy: { sort: "asc" } },
      sections: { orderBy: { sort: "asc" }, include: { option: true, lines: { orderBy: [{ sort: "asc" }, { id: "asc" }], include: { item: true, assembly: { include: { inputs: { orderBy: { sort: "asc" } } } } } } } },
    },
  });
  const totals = estimateTotals(
    est.sections.map((s) => ({ id: s.id, optionId: s.optionId, lines: s.lines.map((l) => ({ id: l.id, parentLineId: l.parentLineId, quantity: num(l.quantity), wasteBps: l.wasteBps, unitCostCents: l.unitCostCents, markupBps: l.markupBps })) })),
    est.options.map((o) => ({ id: o.id, name: o.name, kind: o.kind, groupKey: o.groupKey })),
  );
  return { est, totals };
}

export async function estimatePurchaseList(db: Db, estimateId: string, opts: { includeOptionIds?: string[] } = {}) {
  const { est } = await loadEstimate(db, estimateId);
  const edges = [...UNIVERSAL_CONVERSIONS, ...(await conversionEdges(db))];
  const inc = new Set(opts.includeOptionIds ?? []);
  const lines = est.sections.filter((s) => !s.optionId || inc.has(s.optionId)).flatMap((s) => s.lines).filter((l) => l.item && l.type === "MATERIAL");
  const inputs: PurchaseInput[] = [];
  for (const l of lines) {
    const it = l.item!;
    let vendorName: string | null = null;
    let vendorUnitCostCents: number | null = null;
    if (it.preferredVendorId) {
      const p = (await currentVendorPrices(db, it.id)).find((v) => v.vendorId === it.preferredVendorId);
      vendorName = p?.vendor.name ?? null;
      if (p) {
        const r = convert(1, it.purchaseUnit, p.unit, edges, it.id);
        vendorUnitCostCents = r.ok ? Math.round(p.costCents * r.value) : null;
      }
    }
    inputs.push({ lineId: l.id, itemId: it.id, itemName: it.name, quantity: num(l.quantity), unit: l.unit, wasteBps: l.wasteBps, purchaseUnit: it.purchaseUnit, purchaseIncrement: num(it.purchaseIncrement), vendorName, vendorUnitCostCents });
  }
  return purchaseList(inputs, edges);
}
