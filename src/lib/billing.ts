// Billing schedules, invoices, payments, commissions, WIP and job costing.
import { Prisma, type PrismaClient } from "@prisma/client";
import { audit } from "./audit";
import { currentContract } from "./contract";
import { feeCents, wipRow, commissionCents, allocate } from "./billing-math";
import { syncSafe } from "./qbo";

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;

export type ScheduleRow = { name: string; kind: "DEPOSIT" | "MILESTONE" | "PROGRESS" | "FINAL"; bps: number; trigger?: string | null };

export function defaultSchedule(depositBps: number): ScheduleRow[] {
  const rest = 10000 - depositBps;
  const start = Math.round(rest * 0.55), sub = Math.round(rest * 0.35);
  return [
    { name: "Deposit on signing", kind: "DEPOSIT", bps: depositBps, trigger: "WON" },
    { name: "Project start / materials delivered", kind: "MILESTONE", bps: start, trigger: "IN_PROGRESS" },
    { name: "Substantial completion", kind: "MILESTONE", bps: sub, trigger: "SUBSTANTIALLY_COMPLETE" },
    { name: "Final", kind: "FINAL", bps: rest - start - sub, trigger: "FINAL_INVOICE" },
  ];
}

export async function nextNumber(db: Db, model: "invoice" | "purchaseOrder" | "proposal", orgId: string, start: number) {
  const where = { job: { orgId } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const agg = await (db[model] as any).aggregate({ where, _max: { number: true } });
  return (agg._max.number ?? start) + 1;
}

/** Billing items from the signed payment schedule. Amounts are % of base contract; COs add their own items. */
export async function createBillingItems(tx: Tx, jobId: string, schedule: ScheduleRow[]) {
  for (const [i, r] of schedule.entries()) {
    await tx.billingItem.create({ data: { jobId, name: r.name, kind: r.kind, bps: r.bps, trigger: (r.trigger ?? null) as never, sort: i } });
  }
}

/** Amount for a billing item given the base contract value. */
export async function billingItemAmounts(db: Db, jobId: string) {
  const c = await currentContract(db, jobId);
  const items = await db.billingItem.findMany({ where: { jobId }, orderBy: { sort: "asc" }, include: { changeOrder: true, invoice: true } });
  const pctItems = items.filter((i) => i.bps != null);
  const amounts = allocate(c.baseValueCents, pctItems.map((i) => i.bps!));
  const amountOf = new Map(pctItems.map((i, k) => [i.id, amounts[k]]));
  return { contract: c, items: items.map((i) => ({ ...i, amount: i.amountCents ?? amountOf.get(i.id) ?? 0 })) };
}

async function retainageFor(db: Db, jobId: string, kind: string, subtotal: number) {
  const job = await db.job.findUniqueOrThrow({ where: { id: jobId } });
  if (!job.retainageBps || kind === "DEPOSIT") return { held: 0, released: 0 };
  if (kind === "FINAL") {
    const prior = await db.invoice.aggregate({ where: { jobId, status: { not: "VOID" } }, _sum: { retainageHeldCents: true, retainageReleasedCents: true } });
    return { held: 0, released: (prior._sum.retainageHeldCents ?? 0) - (prior._sum.retainageReleasedCents ?? 0) };
  }
  return { held: Math.round((subtotal * job.retainageBps) / 10000), released: 0 };
}

/** Invoice a billing item plus any CO items riding on it. */
export async function invoiceBillingItem(tx: Tx, actor: { id: string; orgId: string }, itemId: string, opts: { send?: boolean; at?: Date } = {}) {
  const { items, contract } = await billingItemAmounts(tx, (await tx.billingItem.findUniqueOrThrow({ where: { id: itemId } })).jobId);
  const item = items.find((i) => i.id === itemId)!;
  if (item.invoiceId) throw new Error("Already invoiced");
  const riders = items.filter((i) => i.attachToId === item.id && !i.invoiceId);
  const lines = [{ description: `${item.name}${item.bps != null ? ` (${(item.bps / 100).toFixed(0)}% of base contract ${(contract.baseValueCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })})` : ""}`, amountCents: item.amount }];
  for (const r of riders) lines.push({ description: r.name, amountCents: r.amount });
  // Final invoice sweeps up anything not yet billed (unbilled COs, rounding)
  if (item.kind === "FINAL") {
    const unbilled = items.filter((i) => !i.invoiceId && i.id !== item.id && !riders.includes(i) && i.kind === "CHANGE_ORDER");
    for (const u of unbilled) { lines.push({ description: u.name, amountCents: u.amount }); riders.push(u); }
    const billed = await tx.invoice.aggregate({ where: { jobId: item.jobId, status: { not: "VOID" }, kind: { not: "PROGRESS" } }, _sum: { subtotalCents: true } });
    const progress = await tx.invoice.aggregate({ where: { jobId: item.jobId, status: { not: "VOID" }, kind: "PROGRESS" }, _sum: { subtotalCents: true } });
    const remaining = contract.valueCents - (billed._sum.subtotalCents ?? 0) - (progress._sum.subtotalCents ?? 0) - lines.reduce((a, l) => a + l.amountCents, 0);
    if (remaining !== 0) lines.push({ description: remaining > 0 ? "Balance of contract" : "Credit: billed ahead of schedule", amountCents: remaining });
  }
  return createInvoice(tx, actor, item.jobId, item.kind, lines, [item.id, ...riders.map((r) => r.id)], opts);
}

/** Progress bill: bring billing up to pct of the current contract. */
export async function invoiceProgress(tx: Tx, actor: { id: string; orgId: string }, jobId: string, pctBps: number, opts: { send?: boolean; at?: Date } = {}) {
  const c = await currentContract(tx, jobId);
  const billed = await tx.invoice.aggregate({ where: { jobId, status: { not: "VOID" } }, _sum: { subtotalCents: true } });
  const target = Math.round((c.valueCents * pctBps) / 10000);
  const amount = target - (billed._sum.subtotalCents ?? 0);
  if (amount <= 0) throw new Error(`Already billed ${(((billed._sum.subtotalCents ?? 0) / c.valueCents) * 100).toFixed(1)}% of the contract.`);
  return createInvoice(tx, actor, jobId, "PROGRESS", [{ description: `Progress billing to ${(pctBps / 100).toFixed(1)}% complete`, amountCents: amount }], [], opts);
}

export async function createInvoice(tx: Tx, actor: { id: string; orgId: string }, jobId: string, kind: "DEPOSIT" | "MILESTONE" | "PROGRESS" | "FINAL" | "CHANGE_ORDER", lines: { description: string; amountCents: number }[], itemIds: string[], opts: { send?: boolean; at?: Date } = {}) {
  const subtotal = lines.reduce((a, l) => a + l.amountCents, 0);
  const ret = await retainageFor(tx, jobId, kind, subtotal);
  const number = await nextNumber(tx, "invoice", actor.orgId, 5000);
  const at = opts.at ?? new Date();
  const inv = await tx.invoice.create({
    data: {
      jobId, number, kind, subtotalCents: subtotal, retainageHeldCents: ret.held, retainageReleasedCents: ret.released, totalCents: subtotal - ret.held + ret.released,
      status: opts.send ? "SENT" : "DRAFT", issuedAt: opts.send ? at : null, dueAt: opts.send ? new Date(+at + (kind === "DEPOSIT" ? 7 : 15) * 86400000) : null,
      lines: { create: lines.map((l, i) => ({ ...l, sort: i })) },
    },
  });
  if (itemIds.length) await tx.billingItem.updateMany({ where: { id: { in: itemIds } }, data: { invoiceId: inv.id } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "Invoice", entityId: inv.id, jobId, action: "create", data: { number, kind, subtotal, held: ret.held, released: ret.released } });
  if (opts.send) await notifyInvoice(tx, inv.id);
  return inv;
}

export async function sendInvoice(tx: Tx, actor: { id: string; orgId: string }, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (inv.status !== "DRAFT") return inv;
  const now = new Date();
  const u = await tx.invoice.update({ where: { id: invoiceId }, data: { status: "SENT", issuedAt: now, dueAt: new Date(+now + 15 * 86400000) } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "Invoice", entityId: invoiceId, jobId: inv.jobId, action: "send" });
  await notifyInvoice(tx, invoiceId);
  return u;
}

async function notifyInvoice(tx: Tx, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { job: { include: { client: true } } } });
  await tx.outboxMessage.create({ data: { orgId: inv.job.orgId, jobId: inv.jobId, to: inv.job.client.email ?? "(no email)", subject: `Invoice #${inv.number} for ${inv.job.name}`, body: `Amount due ${(inv.totalCents / 100).toFixed(2)}. Pay online: /pay/${inv.token}` } });
}

export async function invoiceBalance(db: Db, invoiceId: string) {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { payments: true } });
  const paid = inv.payments.reduce((a, p) => a + p.amountCents, 0);
  return { inv, paid, balance: inv.totalCents - paid };
}

/** Record a payment. Card/ACH fees are added on top only when the org passes fees through. */
export async function recordPayment(tx: Tx, actor: { id: string; orgId: string }, invoiceId: string, p: { amountCents: number; method: "CARD" | "ACH" | "CHECK" | "CASH" | "OTHER"; reference?: string | null; testMode?: boolean; at?: Date }) {
  const { inv, balance } = await invoiceBalance(tx, invoiceId);
  if (inv.status === "VOID" || inv.status === "DRAFT") throw new Error("Invoice is not open for payment.");
  if (p.amountCents <= 0 || p.amountCents > balance) throw new Error(`Payment must be between $0.01 and the balance of ${(balance / 100).toFixed(2)}.`);
  const org = await tx.organization.findUniqueOrThrow({ where: { id: actor.orgId } });
  const fee = org.passCardFees ? feeCents(p.amountCents, p.method, org) : 0;
  const pay = await tx.payment.create({ data: { invoiceId, amountCents: p.amountCents, feeCents: fee, method: p.method, reference: p.reference ?? null, testMode: !!p.testMode, receivedAt: p.at ?? new Date() } });
  const newBal = balance - p.amountCents;
  await tx.invoice.update({ where: { id: invoiceId }, data: { status: newBal === 0 ? "PAID" : "PARTIAL" } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "Payment", entityId: pay.id, jobId: inv.jobId, action: "create", data: { invoice: inv.number, amount: p.amountCents, method: p.method, fee } });
  await accrueCommissions(tx, inv.jobId, "ON_COLLECTION", `payment:${pay.id}`, p.amountCents, p.at);
  return pay;
}

// ───────── Commissions ─────────
/** Accrue commissions for the job's salesperson. For ON_SIGNING the slice is the contract (or CO) value;
 *  for ON_COLLECTION it is the collected amount, with cost apportioned at the job's estimated margin. */
export async function accrueCommissions(tx: Tx, jobId: string, trigger: "ON_SIGNING" | "ON_COLLECTION", source: string, priceCents: number, at?: Date, costCents?: number) {
  const job = await tx.job.findUniqueOrThrow({ where: { id: jobId } });
  if (!job.salespersonId) return;
  const rules = await tx.commissionRule.findMany({ where: { userId: job.salespersonId, trigger, active: true } });
  if (!rules.length) return;
  const c = await currentContract(tx, jobId);
  const cost = costCents ?? (c.valueCents ? Math.round((priceCents * c.estCostCents) / c.valueCents) : 0);
  for (const r of rules) {
    const amount = commissionCents(r, priceCents, cost, c.estMarginBps);
    if (amount === 0) continue;
    await tx.commissionAccrual.upsert({
      where: { ruleId_source: { ruleId: r.id, source } },
      create: { jobId, userId: job.salespersonId, ruleId: r.id, amountCents: amount, basisCents: r.basis === "PRICE" ? priceCents : priceCents - cost, source, earnedAt: at ?? new Date() },
      update: {},
    });
  }
}

// ───────── WIP and job costing ─────────
export async function jobFinancials(db: Db, jobId: string) {
  const c = await currentContract(db, jobId);
  const [costs, invoices] = await Promise.all([
    db.costEntry.findMany({ where: { jobId } }),
    db.invoice.findMany({ where: { jobId, status: { not: "VOID" } }, include: { payments: true } }),
  ]);
  const costToDate = costs.filter((x) => x.type !== "WARRANTY").reduce((a, x) => a + x.amountCents, 0);
  const billed = invoices.filter((i) => i.status !== "DRAFT").reduce((a, i) => a + i.subtotalCents, 0);
  const collected = invoices.flatMap((i) => i.payments).reduce((a, p) => a + p.amountCents, 0);
  const retainageHeld = invoices.reduce((a, i) => a + i.retainageHeldCents - i.retainageReleasedCents, 0);
  // Once work is complete, the forecast is the actual: estimated cost at completion = cost to date.
  const job = await db.job.findUniqueOrThrow({ where: { id: jobId } });
  const workComplete = ["FINAL_INVOICE", "CLOSED", "WARRANTY", "ARCHIVED"].includes(job.stage);
  const wip = wipRow({ contractCents: c.valueCents, estCostCents: workComplete ? costToDate : c.estCostCents, costToDateCents: costToDate, billedCents: billed, collectedCents: collected });
  return { contract: c, costs, invoices, wip, retainageHeld, workComplete, estimatedCostCents: c.estCostCents, warrantyCost: costs.filter((x) => x.type === "WARRANTY").reduce((a, x) => a + x.amountCents, 0) };
}

/** Estimated vs actual by cost type (labor, material, equipment, sub, other). */
export async function costingByType(db: Db, jobId: string) {
  const c = await currentContract(db, jobId);
  const est: Record<string, number> = { LABOR: 0, MATERIAL: 0, EQUIPMENT: 0, SUB: 0, OTHER: 0 };
  const snap = (c.baseline?.snapshot ?? { sections: [] }) as unknown as { sections: { lines: { id: string; parentLineId: string | null; type: string; quantity: number; wasteBps: number; unitCostCents: number; markupBps: number }[] }[] };
  const { lineTotals } = await import("./estimate-math");
  const leaves = [
    ...snap.sections.flatMap((s) => s.lines.filter((l) => !s.lines.some((k) => k.parentLineId === l.id))),
    ...c.changeOrders.filter((x) => x.co.status === "APPROVED").flatMap((x) => x.co.lines.filter((l) => !x.co.lines.some((k) => k.parentLineId === l.id)).map((l) => ({ ...l, quantity: Number(l.quantity) }))),
  ];
  for (const l of leaves) est[l.type in est ? l.type : "OTHER"] += lineTotals(l).costCents;
  const actual: Record<string, number> = { LABOR: 0, MATERIAL: 0, EQUIPMENT: 0, SUB: 0, OTHER: 0 };
  for (const x of await db.costEntry.findMany({ where: { jobId, type: { not: "WARRANTY" } } })) actual[x.type] += x.amountCents;
  return Object.keys(est).map((k) => ({ type: k, estimated: est[k], actual: actual[k], variance: est[k] - actual[k] }));
}

export async function costingByTask(db: Db, jobId: string) {
  const tasks = await db.task.findMany({ where: { jobId }, orderBy: { sort: "asc" }, include: { timeEntries: { include: { costEntry: true } }, costEntries: true } });
  return tasks.map((t) => {
    const hours = t.timeEntries.reduce((a, e) => a + (e.clockOut ? (+e.clockOut - +e.clockIn) / 3600000 : 0), 0);
    return { id: t.id, title: t.title, phase: t.phase, status: t.status, estHours: Number(t.estimatedHours), actualHours: Math.round(hours * 100) / 100, actualCost: t.costEntries.reduce((a, x) => a + x.amountCents, 0) };
  });
}

export { syncSafe };
