// Change orders: structured deltas against the baseline, approved in one transaction that updates everything.
import { Prisma } from "@prisma/client";
import { audit } from "./audit";
import { expandAssembly } from "./estimate-math";
import { coLineLike, laborHours, linesTotals, type Snapshot } from "./contract";
import { CHANGE_ORDER_STAGES, type Stage } from "./lifecycle";
import { extendSchedule } from "./build";
import { accrueCommissions, billingItemAmounts, invoiceBillingItem } from "./billing";
import { systemActor } from "./services";
import { CONSENT_TEXT, type SignInput } from "./sell";
import { createHash } from "node:crypto";

type Tx = Prisma.TransactionClient;
const D = (n: number) => new Prisma.Decimal(n);

export async function createChangeOrder(tx: Tx, actor: { id: string; orgId: string }, jobId: string, data: { title: string; reason?: string | null; scheduleImpactDays?: number; billing?: "NEXT_INVOICE" | "ON_APPROVAL" }) {
  const job = await tx.job.findUniqueOrThrow({ where: { id: jobId }, include: { contractBaseline: true } });
  if (!CHANGE_ORDER_STAGES.includes(job.stage as Stage)) throw new Error("Change orders can be made once a job is scheduled and until it is substantially complete.");
  if (!job.contractBaseline) throw new Error("This job has no signed contract.");
  const agg = await tx.changeOrder.aggregate({ where: { jobId }, _max: { number: true } });
  const co = await tx.changeOrder.create({ data: { jobId, number: (agg._max.number ?? 0) + 1, title: data.title, reason: data.reason ?? null, scheduleImpactDays: data.scheduleImpactDays ?? 0, billing: data.billing ?? "NEXT_INVOICE" } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "ChangeOrder", entityId: co.id, jobId, action: "create", data: { number: co.number, title: co.title } });
  return co;
}

async function draft(tx: Tx, coId: string) {
  const co = await tx.changeOrder.findUniqueOrThrow({ where: { id: coId } });
  if (co.status !== "DRAFT") throw new Error("Only draft change orders can be edited.");
  return co;
}

export async function coAddAssembly(tx: Tx, coId: string, assemblyId: string, inputs: Record<string, number>, section = "Change", sign: 1 | -1 = 1) {
  await draft(tx, coId);
  const a = await tx.assembly.findUniqueOrThrow({ where: { id: assemblyId }, include: { inputs: { orderBy: { sort: "asc" } }, components: { include: { item: true } } } });
  const vals: Record<string, number> = {};
  for (const i of a.inputs) vals[i.key] = inputs[i.key] ?? Number(i.defaultValue);
  const sort = await tx.changeOrderLine.count({ where: { changeOrderId: coId, parentLineId: null } });
  const parent = await tx.changeOrderLine.create({ data: { changeOrderId: coId, assemblyId, inputs: vals, section, description: (sign < 0 ? "Remove: " : "") + a.name, quantity: D(sign * (a.inputs[0] ? vals[a.inputs[0].key] : 1)), unit: a.primaryUnit, sort } });
  const drafts = expandAssembly({ inputs: a.inputs.map((i) => ({ key: i.key, defaultValue: Number(i.defaultValue) })), components: a.components }, vals);
  await tx.changeOrderLine.createMany({ data: drafts.map((d) => ({ changeOrderId: coId, parentLineId: parent.id, itemId: d.itemId, section, description: d.description, type: d.type as never, quantity: D(sign * d.quantity), unit: d.unit, wasteBps: d.wasteBps, unitCostCents: d.unitCostCents, markupBps: d.markupBps, sort: d.sort })) });
  return parent;
}

export async function coAddItem(tx: Tx, coId: string, itemId: string, quantity: number, section = "Change") {
  await draft(tx, coId);
  const it = await tx.catalogItem.findUniqueOrThrow({ where: { id: itemId } });
  const sort = await tx.changeOrderLine.count({ where: { changeOrderId: coId, parentLineId: null } });
  return tx.changeOrderLine.create({ data: { changeOrderId: coId, itemId, section, description: it.name, type: it.type, quantity: D(quantity), unit: it.estUnit, unitCostCents: it.unitCostCents, markupBps: it.markupBps, sort } });
}

export async function coAddMisc(tx: Tx, coId: string, l: { description: string; type: string; quantity: number; unit: string; unitCostCents: number; markupBps: number; section?: string }) {
  await draft(tx, coId);
  const sort = await tx.changeOrderLine.count({ where: { changeOrderId: coId, parentLineId: null } });
  return tx.changeOrderLine.create({ data: { changeOrderId: coId, section: l.section ?? "Change", description: l.description, type: l.type as never, quantity: D(l.quantity), unit: l.unit, unitCostCents: l.unitCostCents, markupBps: l.markupBps, sort } });
}

/** Remove (credit) a sold baseline line: copy it and its children at the sold prices with negative quantity. */
export async function coRemoveBaselineLine(tx: Tx, coId: string, baselineLineId: string, fraction = 1) {
  const co = await draft(tx, coId);
  const b = await tx.contractBaseline.findUniqueOrThrow({ where: { jobId: co.jobId } });
  const snap = b.snapshot as unknown as Snapshot;
  const sec = snap.sections.find((s) => s.lines.some((l) => l.id === baselineLineId));
  if (!sec) throw new Error("Line not in the signed contract.");
  const line = sec.lines.find((l) => l.id === baselineLineId)!;
  const sort = await tx.changeOrderLine.count({ where: { changeOrderId: coId, parentLineId: null } });
  const mk = (l: typeof line, parentLineId: string | null) => ({ changeOrderId: coId, parentLineId, itemId: l.itemId, assemblyId: l.assemblyId ?? null, section: sec.name, description: (parentLineId ? "" : "Remove: ") + l.description, type: l.type as never, quantity: D(-l.quantity * fraction), unit: l.unit, wasteBps: l.wasteBps, unitCostCents: l.unitCostCents, markupBps: l.markupBps, sort });
  const parent = await tx.changeOrderLine.create({ data: mk(line, null) });
  const kids = sec.lines.filter((l) => l.parentLineId === line.id);
  if (kids.length) await tx.changeOrderLine.createMany({ data: kids.map((k) => mk(k, parent.id)) });
  return parent;
}

export async function coTotals(tx: Tx, coId: string) {
  const lines = await tx.changeOrderLine.findMany({ where: { changeOrderId: coId } });
  const ls = lines.map(coLineLike);
  return { totals: linesTotals(ls), hours: laborHours(ls), lines };
}

export async function sendChangeOrder(tx: Tx, actor: { id: string; orgId: string }, coId: string) {
  const co = await draft(tx, coId);
  const { lines } = await coTotals(tx, coId);
  if (!lines.length) throw new Error("Add at least one line.");
  const job = await tx.job.findUniqueOrThrow({ where: { id: co.jobId }, include: { client: true } });
  await tx.changeOrder.update({ where: { id: coId }, data: { status: "SENT", sentAt: new Date() } });
  await tx.outboxMessage.create({ data: { orgId: actor.orgId, jobId: co.jobId, to: job.client.email ?? "(no email)", subject: `Change order #${co.number} for ${job.name}`, body: `Please review and approve: /co/${co.token}` } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "ChangeOrder", entityId: coId, jobId: co.jobId, action: "send" });
}

export async function coDocumentHash(tx: Tx, coId: string) {
  const co = await tx.changeOrder.findUniqueOrThrow({ where: { id: coId }, include: { lines: { orderBy: [{ sort: "asc" }, { id: "asc" }] } } });
  const t = linesTotals(co.lines.map(coLineLike));
  return createHash("sha256").update(JSON.stringify({ n: co.number, title: co.title, days: co.scheduleImpactDays, price: t.priceCents, lines: co.lines.filter((l) => !l.parentLineId).map((l) => [l.description, Number(l.quantity), l.unit]) })).digest("hex");
}

/**
 * Approve: ONE transaction updates contract value (derived), scope (CO lines join the contract),
 * tasks, materials (derived purchase list), schedule, billing and commissions.
 */
export async function approveChangeOrder(tx: Tx, coId: string, by: { signature?: SignInput; actor?: { id: string; orgId: string } }) {
  const co = await tx.changeOrder.findUniqueOrThrow({ where: { id: coId }, include: { job: true } });
  if (co.status !== "SENT") throw new Error(co.status === "APPROVED" ? "Already approved." : "This change order isn't awaiting approval.");
  const at = by.signature?.at ?? new Date();
  const hash = await coDocumentHash(tx, coId);
  if (by.signature) {
    const s = by.signature;
    if (!s.consent) throw new Error("Please agree to sign electronically.");
    if (!s.signerName.trim()) throw new Error("Enter your full name.");
    if (s.method === "TYPED" && !s.typedName?.trim()) throw new Error("Type your name to sign.");
    if (s.method === "DRAWN" && !s.imageData?.startsWith("data:image/png;base64,")) throw new Error("Draw your signature.");
    await tx.signature.create({ data: { entity: "ChangeOrder", entityId: coId, signerName: s.signerName.trim(), signerEmail: s.signerEmail ?? null, method: s.method, typedName: s.typedName ?? null, imageData: s.imageData ?? null, consentText: CONSENT_TEXT, ip: s.ip ?? null, userAgent: s.userAgent ?? null, docHash: hash, signedAt: at } });
  }
  const actor = by.actor ?? (await systemActor(tx, co.jobId));
  const { totals, hours } = await coTotals(tx, coId);
  await tx.changeOrder.update({ where: { id: coId }, data: { status: "APPROVED", approvedAt: at } });
  // tasks
  const taskSort = await tx.task.count({ where: { jobId: co.jobId } });
  const task = await tx.task.create({ data: { jobId: co.jobId, title: `CO #${co.number}: ${co.title}`, phase: `Change order #${co.number}`, estimatedHours: D(Math.round(hours * 100) / 100), sort: taskSort, changeOrderId: coId } });
  // schedule
  const block = await extendSchedule(tx, co.jobId, co.scheduleImpactDays);
  // billing: ride on the next unbilled milestone, or bill now
  const { items } = await billingItemAmounts(tx, co.jobId);
  const next = items.find((i) => !i.invoiceId && i.kind !== "CHANGE_ORDER" && i.kind !== "DEPOSIT");
  const item = await tx.billingItem.create({ data: { jobId: co.jobId, name: `Change order #${co.number}: ${co.title}`, kind: "CHANGE_ORDER", amountCents: totals.priceCents, changeOrderId: coId, attachToId: co.billing === "NEXT_INVOICE" && next ? next.id : null, sort: 1000 + co.number } });
  let invoiceId: string | null = null;
  if (co.billing === "ON_APPROVAL" || !next) invoiceId = (await invoiceBillingItem(tx, actor, item.id, { send: true, at })).id;
  // commissions on the delta
  await accrueCommissions(tx, co.jobId, "ON_SIGNING", `change_order:${coId}`, totals.priceCents, at, totals.costCents);
  await audit(tx, { orgId: actor.orgId, actorId: by.actor?.id ?? null, entity: "ChangeOrder", entityId: coId, jobId: co.jobId, action: "approve", data: { price: totals.priceCents, cost: totals.costCents, hours, taskId: task.id, scheduleBlockId: block?.id ?? null, days: co.scheduleImpactDays, billingItemId: item.id, attachedTo: item.attachToId, invoiceId, signedBy: by.signature?.signerName } });
  return { task, block, item, invoiceId, totals };
}

export async function rejectChangeOrder(tx: Tx, coId: string, reason: string | null) {
  const co = await tx.changeOrder.findUniqueOrThrow({ where: { id: coId } });
  if (co.status !== "SENT") throw new Error("This change order isn't awaiting approval.");
  await tx.changeOrder.update({ where: { id: coId }, data: { status: "REJECTED", rejectedAt: new Date(), reason: reason ? `${co.reason ?? ""}\nClient declined: ${reason}`.trim() : co.reason } });
  const actor = await systemActor(tx, co.jobId);
  await audit(tx, { orgId: actor.orgId, actorId: null, entity: "ChangeOrder", entityId: coId, jobId: co.jobId, action: "reject", data: { reason } });
}
