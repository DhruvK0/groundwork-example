"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import "@/lib/closeout";
import { s, opt, n, ctx, need, attempt } from "./util";
import { invoiceBillingItem, invoiceProgress, sendInvoice, recordPayment, invoiceBalance } from "@/lib/billing";
import { afterPayment } from "@/lib/sell";
import { audit } from "@/lib/audit";
import { toCents, pctToBps } from "@/lib/money";
import { syncInvoice, syncPayment, syncSafe, syncCustomer, syncBill, pullPayments } from "@/lib/qbo";
import { completeWarrantyVisit } from "@/lib/closeout";

const MONEY = ["OWNER", "OFFICE"];
const back = (jobId: string) => `/jobs/${jobId}/money`;

export async function invoiceItemAction(f: FormData) {
  const { user, a } = await ctx(); need(MONEY.includes(user.role) || user.role === "PM");
  const item = await prisma.billingItem.findFirstOrThrow({ where: { id: s(f, "itemId"), job: { orgId: user.orgId } } });
  const inv = await attempt(back(item.jobId), () => prisma.$transaction((tx) => invoiceBillingItem(tx, a, item.id, { send: f.get("send") === "on" }), { timeout: 30000 }));
  await syncSafe(() => syncInvoice(prisma, user.orgId, inv.id));
  revalidatePath(back(item.jobId));
}
export async function progressInvoiceAction(f: FormData) {
  const { user, a } = await ctx(); need(MONEY.includes(user.role));
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const inv = await attempt(back(jobId), () => prisma.$transaction((tx) => invoiceProgress(tx, a, jobId, pctToBps(s(f, "pct")), { send: f.get("send") === "on" })));
  await syncSafe(() => syncInvoice(prisma, user.orgId, inv.id));
  revalidatePath(back(jobId));
}
export async function sendInvoiceAction(f: FormData) {
  const { user, a } = await ctx(); need(MONEY.includes(user.role));
  const inv = await prisma.invoice.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  await prisma.$transaction((tx) => sendInvoice(tx, a, inv.id));
  await syncSafe(() => syncInvoice(prisma, user.orgId, inv.id));
  revalidatePath(back(inv.jobId)); revalidatePath("/invoices");
}
export async function voidInvoiceAction(f: FormData) {
  const { user } = await ctx(); need(MONEY.includes(user.role));
  const inv = await prisma.invoice.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } }, include: { payments: true } });
  await attempt(back(inv.jobId), async () => {
    if (inv.payments.length) throw new Error("Can't void an invoice with payments.");
    await prisma.$transaction([prisma.billingItem.updateMany({ where: { invoiceId: inv.id }, data: { invoiceId: null } }), prisma.invoice.update({ where: { id: inv.id }, data: { status: "VOID" } })]);
    await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "Invoice", entityId: inv.id, jobId: inv.jobId, action: "void" });
  });
  revalidatePath(back(inv.jobId));
}
export async function manualPaymentAction(f: FormData) {
  const { user, a } = await ctx(); need(MONEY.includes(user.role));
  const inv = await prisma.invoice.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  const { balance } = await invoiceBalance(prisma, inv.id);
  const pay = await attempt(back(inv.jobId), () => prisma.$transaction(async (tx) => {
    const p = await recordPayment(tx, a, inv.id, { amountCents: s(f, "amount") ? toCents(s(f, "amount")) : balance, method: (s(f, "method") || "CHECK") as never, reference: opt(f, "reference") });
    await afterPayment(tx, inv.id);
    return p;
  }, { timeout: 30000 }));
  await syncSafe(() => syncPayment(prisma, user.orgId, pay.id));
  revalidatePath(back(inv.jobId)); revalidatePath("/invoices");
}
export async function setRetainageAction(f: FormData) {
  const { user } = await ctx(); need(MONEY.includes(user.role));
  const jobId = s(f, "jobId");
  await prisma.job.update({ where: { id: (await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } })).id }, data: { retainageBps: pctToBps(s(f, "pct") || "0") } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "Job", entityId: jobId, jobId, action: "retainage", data: { pct: s(f, "pct") } });
  revalidatePath(back(jobId));
}
export async function remindAction(f: FormData) {
  const { user } = await ctx(); need(MONEY.includes(user.role));
  const ids = f.getAll("id").map(String);
  const invs = await prisma.invoice.findMany({ where: { id: { in: ids }, job: { orgId: user.orgId }, status: { in: ["SENT", "PARTIAL"] } }, include: { job: { include: { client: true } }, payments: true } });
  for (const inv of invs) {
    const bal = inv.totalCents - inv.payments.reduce((x, p) => x + p.amountCents, 0);
    await prisma.outboxMessage.create({ data: { orgId: user.orgId, jobId: inv.jobId, to: inv.job.client.email ?? "(no email)", subject: `Reminder: invoice #${inv.number} for ${inv.job.name}`, body: `Balance ${(bal / 100).toFixed(2)} was due ${inv.dueAt?.toDateString()}. Pay online: /pay/${inv.token}` } });
    await prisma.invoice.update({ where: { id: inv.id }, data: { reminders: { increment: 1 }, lastReminderAt: new Date() } });
  }
  revalidatePath("/invoices");
}
export async function costEntryAction(f: FormData) {
  const { user } = await ctx(); need(MONEY.includes(user.role) || user.role === "PM");
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const ce = await prisma.costEntry.create({ data: { jobId, type: s(f, "type") as never, amountCents: toCents(s(f, "amount")), date: new Date(s(f, "date") || Date.now()), description: s(f, "description") || "Cost", vendorId: opt(f, "vendorId"), taskId: opt(f, "taskId") } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "CostEntry", entityId: ce.id, jobId, action: "create", data: { type: ce.type, amount: ce.amountCents } });
  if (ce.vendorId) await syncSafe(() => syncBill(prisma, user.orgId, ce.id));
  revalidatePath(back(jobId));
}

// ── Commissions ──
export async function commissionRuleAction(f: FormData) {
  const { user } = await ctx(); need(user.role === "OWNER");
  await prisma.user.findFirstOrThrow({ where: { id: s(f, "userId"), orgId: user.orgId } });
  await prisma.commissionRule.updateMany({ where: { userId: s(f, "userId"), trigger: s(f, "trigger") as never }, data: { active: false } });
  const r = await prisma.commissionRule.create({ data: { userId: s(f, "userId"), basis: s(f, "basis") as never, rateBps: pctToBps(s(f, "rate")), minMarginBps: s(f, "minMargin") ? pctToBps(s(f, "minMargin")) : null, trigger: s(f, "trigger") as never } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "CommissionRule", entityId: r.id, action: "create", data: { userId: r.userId, basis: r.basis, rate: r.rateBps, trigger: r.trigger } });
  revalidatePath("/commissions");
}
export async function payCommissionsAction(f: FormData) {
  const { user } = await ctx(); need(MONEY.includes(user.role));
  const ids = f.getAll("id").map(String);
  const r = await prisma.commissionAccrual.updateMany({ where: { id: { in: ids }, job: { orgId: user.orgId }, paidAt: null }, data: { paidAt: new Date() } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "CommissionAccrual", entityId: ids.join(","), action: "pay", data: { count: r.count } });
  revalidatePath("/commissions");
}

// ── Warranty ──
export async function scheduleWarrantyVisitAction(f: FormData) {
  const { user } = await ctx(); need(["OWNER", "PM", "OFFICE"].includes(user.role));
  const id = opt(f, "id");
  if (id) { const v = await prisma.warrantyVisit.findFirstOrThrow({ where: { id, job: { orgId: user.orgId } } }); await prisma.warrantyVisit.update({ where: { id }, data: { scheduledAt: new Date(s(f, "scheduledAt")) } }); revalidatePath(`/jobs/${v.jobId}/warranty`); return; }
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  await prisma.warrantyVisit.create({ data: { jobId, kind: "SCHEDULED", scheduledAt: new Date(s(f, "scheduledAt")), issue: opt(f, "issue") } });
  revalidatePath(`/jobs/${jobId}/warranty`); revalidatePath("/warranty");
}
export async function completeWarrantyVisitAction(f: FormData) {
  const { user, a } = await ctx(); need(["OWNER", "PM", "OFFICE"].includes(user.role));
  const v = await prisma.warrantyVisit.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  await prisma.$transaction((tx) => completeWarrantyVisit(tx, a, v.id, s(f, "resolution") || "Done", toCents(s(f, "cost") || "0")));
  revalidatePath(`/jobs/${v.jobId}/warranty`); revalidatePath("/warranty");
}

// ── QuickBooks ──
export async function qboSettingsAction(f: FormData) {
  const { user } = await ctx(); need(user.role === "OWNER");
  const map: Record<string, string> = {};
  for (const k of ["CONTRACT", "RETAINAGE", "ACCT_MATERIAL", "ACCT_SUB", "ACCT_EQUIPMENT", "ACCT_OTHER", "ACCT_LABOR"]) if (s(f, k)) map[k] = s(f, k);
  await prisma.organization.update({ where: { id: user.orgId }, data: { qboRealmId: opt(f, "realmId"), qboRefreshToken: s(f, "refreshToken") ? s(f, "refreshToken") : undefined, qboAccessToken: s(f, "refreshToken") ? null : undefined, qboItemMap: map } });
  revalidatePath("/integrations/quickbooks");
}
export async function qboSyncAllAction() {
  const { user } = await ctx(); need(MONEY.includes(user.role));
  const invs = await prisma.invoice.findMany({ where: { job: { orgId: user.orgId }, status: { not: "DRAFT" } }, select: { id: true } });
  const pays = await prisma.payment.findMany({ where: { invoice: { job: { orgId: user.orgId } } }, select: { id: true } });
  const bills = await prisma.costEntry.findMany({ where: { job: { orgId: user.orgId }, vendorId: { not: null } }, select: { id: true } });
  const clients = await prisma.client.findMany({ where: { orgId: user.orgId, jobs: { some: { invoices: { some: {} } } } }, select: { id: true } });
  for (const c of clients) await syncSafe(() => syncCustomer(prisma, user.orgId, c.id));
  for (const i of invs) await syncSafe(() => syncInvoice(prisma, user.orgId, i.id));
  for (const p of pays) await syncSafe(() => syncPayment(prisma, user.orgId, p.id));
  for (const b of bills) await syncSafe(() => syncBill(prisma, user.orgId, b.id));
  await syncSafe(() => pullPayments(prisma, user.orgId, new Date(Date.now() - 30 * 86400000)));
  revalidatePath("/integrations/quickbooks");
}

// ── Settings ──
export async function paymentSettingsAction(f: FormData) {
  const { user } = await ctx(); need(user.role === "OWNER");
  await prisma.organization.update({ where: { id: user.orgId }, data: { depositBps: pctToBps(s(f, "deposit")), passCardFees: f.get("passCardFees") === "on", cardFeeBps: pctToBps(s(f, "cardPct")), cardFeeFixedCents: toCents(s(f, "cardFixed")), achFeeBps: pctToBps(s(f, "achPct")), achFeeCapCents: toCents(s(f, "achCap")), proposalTerms: opt(f, "terms") } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "Organization", entityId: user.orgId, action: "payment_settings" });
  revalidatePath("/settings");
}
export async function crewAction(f: FormData) {
  const { user } = await ctx(); need(["OWNER", "PM", "OFFICE"].includes(user.role));
  const id = opt(f, "id");
  const data = { name: s(f, "name"), color: s(f, "color") || "#4b6b3c", hoursPerWeek: n(f, "hoursPerWeek") || 120 };
  const crew = id ? await prisma.crew.update({ where: { id: (await prisma.crew.findFirstOrThrow({ where: { id, orgId: user.orgId } })).id }, data }) : await prisma.crew.create({ data: { ...data, orgId: user.orgId } });
  const add = opt(f, "addUserId");
  if (add) await prisma.crewMember.upsert({ where: { crewId_userId: { crewId: crew.id, userId: add } }, create: { crewId: crew.id, userId: add }, update: {} });
  revalidatePath("/settings");
}
export async function rateAction(f: FormData) {
  const { user } = await ctx(); need(["OWNER", "OFFICE"].includes(user.role));
  const u = await prisma.user.findFirstOrThrow({ where: { id: s(f, "userId"), orgId: user.orgId } });
  await prisma.user.update({ where: { id: u.id }, data: { burdenedRateCents: s(f, "rate") ? toCents(s(f, "rate")) : null } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "User", entityId: u.id, action: "rate", data: { before: u.burdenedRateCents, after: s(f, "rate") } });
  revalidatePath("/settings");
}
export async function warrantySettingsAction(f: FormData) {
  const { user } = await ctx(); need(user.role === "OWNER");
  const m: Record<string, number> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("w_") && String(v).trim()) m[k.slice(2)] = Number(v);
  await prisma.organization.update({ where: { id: user.orgId }, data: { warrantyMonths: m } });
  revalidatePath("/settings");
}
