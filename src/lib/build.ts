// Production: tasks, schedule, time, daily logs, purchase orders, receipts.
import { Prisma, type PrismaClient } from "@prisma/client";
import { audit } from "./audit";
import { contractPurchaseList, laborHours, type Snapshot } from "./contract";
import { nextNumber } from "./billing";
import { syncBill, syncSafe } from "./qbo";

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;
const D = (n: number) => new Prisma.Decimal(n);
export const dayOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const addDays = (d: Date, n: number) => new Date(+d + n * 86400000);

/** One task per sold section; estimated hours = the section's labor hours. */
export async function generateTasksFromBaseline(tx: Tx, jobId: string) {
  const b = await tx.contractBaseline.findUniqueOrThrow({ where: { jobId } });
  const snap = b.snapshot as unknown as Snapshot;
  const existing = await tx.task.count({ where: { jobId } });
  if (existing) return;
  for (const [i, s] of snap.sections.entries()) {
    await tx.task.create({ data: { jobId, title: s.name, phase: s.optionName ? `${s.name} (${s.optionName})` : s.name, estimatedHours: D(Math.round(laborHours(s.lines) * 100) / 100), sort: i } });
  }
}

export async function scheduleBlock(tx: Tx, actor: { id: string; orgId: string }, data: { jobId: string; crewId: string; startDate: Date; endDate: Date; taskId?: string | null; note?: string | null }) {
  if (data.endDate < data.startDate) throw new Error("End date is before start date.");
  const b = await tx.scheduleBlock.create({ data: { ...data, startDate: dayOnly(data.startDate), endDate: dayOnly(data.endDate) } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "ScheduleBlock", entityId: b.id, jobId: data.jobId, action: "create", data: { crewId: data.crewId, start: data.startDate, end: data.endDate } });
  return b;
}

export async function moveBlock(tx: Tx, actor: { id: string; orgId: string }, blockId: string, crewId: string, startDate: Date) {
  const b = await tx.scheduleBlock.findUniqueOrThrow({ where: { id: blockId } });
  const len = Math.round((+b.endDate - +b.startDate) / 86400000);
  const start = dayOnly(startDate);
  const u = await tx.scheduleBlock.update({ where: { id: blockId }, data: { crewId, startDate: start, endDate: addDays(start, len) } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "ScheduleBlock", entityId: blockId, jobId: b.jobId, action: "move", data: { from: { crewId: b.crewId, start: b.startDate }, to: { crewId, start } } });
  return u;
}

/** Shift the job's latest-ending block by n days (change order schedule impact). */
export async function extendSchedule(tx: Tx, jobId: string, days: number) {
  if (!days) return null;
  const last = await tx.scheduleBlock.findFirst({ where: { jobId }, orderBy: { endDate: "desc" } });
  if (!last) return null;
  return tx.scheduleBlock.update({ where: { id: last.id }, data: { endDate: addDays(last.endDate, days) } });
}

// ───────── Time ─────────
export async function clockIn(tx: Tx, userId: string, jobId: string, taskId?: string | null, at?: Date) {
  const open = await tx.timeEntry.findFirst({ where: { userId, clockOut: null } });
  if (open) throw new Error("You're already clocked in. Clock out first.");
  const u = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  if (u.burdenedRateCents == null) throw new Error("No burdened rate set for this person. Ask the office to set one.");
  return tx.timeEntry.create({ data: { userId, jobId, taskId: taskId ?? null, clockIn: at ?? new Date(), rateCents: u.burdenedRateCents } });
}

export async function clockOut(tx: Tx, userId: string, at?: Date) {
  const open = await tx.timeEntry.findFirst({ where: { userId, clockOut: null }, include: { job: true, user: true } });
  if (!open) throw new Error("You're not clocked in.");
  const out = at ?? new Date();
  const e = await tx.timeEntry.update({ where: { id: open.id }, data: { clockOut: out } });
  const hours = (+out - +open.clockIn) / 3600000;
  await tx.costEntry.create({ data: { jobId: open.jobId, type: "LABOR", amountCents: Math.round(hours * open.rateCents), date: out, description: `${open.user.name}: ${hours.toFixed(2)} h`, taskId: open.taskId, timeEntryId: open.id } });
  return e;
}

// ───────── Purchasing ─────────
/** Create draft POs (one per vendor) for everything in the current contract not yet ordered. */
export async function createPurchaseOrders(tx: Tx, actor: { id: string; orgId: string }, jobId: string) {
  const rows = (await contractPurchaseList(tx, jobId)).filter((r) => r.remainingQuantity && r.remainingQuantity > 0 && r.vendorId);
  const byVendor = new Map<string, typeof rows>();
  for (const r of rows) byVendor.set(r.vendorId!, [...(byVendor.get(r.vendorId!) ?? []), r]);
  const pos = [];
  for (const [vendorId, vr] of byVendor) {
    const number = await nextNumber(tx, "purchaseOrder", actor.orgId, 3000);
    const po = await tx.purchaseOrder.create({
      data: { jobId, vendorId, number, lines: { create: vr.map((r) => ({ itemId: r.itemId, description: r.itemName, quantity: D(r.remainingQuantity!), unit: r.purchaseUnit, unitCostCents: r.unitCostCents ?? 0 })) } },
    });
    await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "PurchaseOrder", entityId: po.id, jobId, action: "create", data: { number, lines: vr.length } });
    pos.push(po);
  }
  return pos;
}

export async function receivePurchaseOrder(tx: Tx, actor: { id: string; orgId: string }, poId: string, opts: { amountCents?: number; at?: Date } = {}) {
  const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: poId }, include: { lines: true, vendor: true } });
  if (po.status === "RECEIVED") throw new Error("Already received.");
  const amount = opts.amountCents ?? po.lines.reduce((a, l) => a + Math.round(Number(l.quantity) * l.unitCostCents), 0);
  const at = opts.at ?? new Date();
  await tx.purchaseOrder.update({ where: { id: poId }, data: { status: "RECEIVED", orderedAt: po.orderedAt ?? at } });
  return recordReceipt(tx, actor, { jobId: po.jobId, vendorId: po.vendorId, poId, amountCents: amount, description: `PO #${po.number} — ${po.vendor.name}`, at });
}

export async function recordReceipt(tx: Tx, actor: { id: string; orgId: string }, r: { jobId: string; vendorId?: string | null; poId?: string | null; amountCents: number; description: string; at?: Date; type?: "MATERIAL" | "EQUIPMENT" | "SUB" | "OTHER" }) {
  const at = r.at ?? new Date();
  const rec = await tx.materialReceipt.create({ data: { jobId: r.jobId, vendorId: r.vendorId ?? null, poId: r.poId ?? null, receivedAt: at, amountCents: r.amountCents, description: r.description } });
  const ce = await tx.costEntry.create({ data: { jobId: r.jobId, type: r.type ?? "MATERIAL", amountCents: r.amountCents, date: at, description: r.description, vendorId: r.vendorId ?? null, receiptId: rec.id } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "MaterialReceipt", entityId: rec.id, jobId: r.jobId, action: "create", data: { amount: r.amountCents, description: r.description } });
  await syncSafe(() => syncBill(tx, actor.orgId, ce.id));
  return rec;
}

/** Backlog in crew-weeks = remaining estimated labor hours on sold, unfinished jobs ÷ total crew hours per week. */
export async function capacity(db: Db, orgId: string) {
  const crews = await db.crew.findMany({ where: { orgId } });
  const weekly = crews.reduce((a, c) => a + c.hoursPerWeek, 0);
  const jobs = await db.job.findMany({ where: { orgId, stage: { in: ["WON", "CONTRACTED", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE"] } }, include: { tasks: { include: { timeEntries: true } } } });
  let remaining = 0;
  const perJob = jobs.map((j) => {
    const est = j.tasks.reduce((a, t) => a + Number(t.estimatedHours), 0);
    const done = j.tasks.flatMap((t) => t.timeEntries).reduce((a, e) => a + (e.clockOut ? (+e.clockOut - +e.clockIn) / 3600000 : 0), 0);
    const rem = Math.max(0, est - done);
    remaining += rem;
    return { jobId: j.id, name: j.name, number: j.number, stage: j.stage, estHours: est, doneHours: done, remainingHours: rem };
  });
  return { crews: crews.length, weeklyHours: weekly, remainingHours: remaining, crewWeeks: weekly ? remaining / (weekly / Math.max(1, crews.length)) : null, weeksOfBacklog: weekly ? remaining / weekly : null, perJob };
}
