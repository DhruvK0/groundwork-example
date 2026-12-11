"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import "@/lib/closeout";
import { s, opt, n, ctx, need, attempt } from "./util";
import { createChangeOrder, coAddAssembly, coAddItem, coAddMisc, coRemoveBaselineLine, sendChangeOrder, approveChangeOrder } from "@/lib/changeorders";
import { toCents, pctToBps } from "@/lib/money";
import { syncInvoice, syncSafe } from "@/lib/qbo";

const CO = ["OWNER", "PM", "SALES", "ESTIMATOR"];
async function coCtx(id: string) {
  const c = await ctx(); need(CO.includes(c.user.role));
  const co = await prisma.changeOrder.findFirstOrThrow({ where: { id, job: { orgId: c.user.orgId } } });
  return { ...c, co, back: `/jobs/${co.jobId}/changes/${co.id}` };
}

export async function createCoAction(f: FormData) {
  const { user, a } = await ctx(); need(CO.includes(user.role));
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const co = await attempt(`/jobs/${jobId}/changes`, () => prisma.$transaction((tx) => createChangeOrder(tx, a, jobId, { title: s(f, "title") || "Change", reason: opt(f, "reason"), scheduleImpactDays: s(f, "days") ? n(f, "days") : 0, billing: s(f, "billing") === "ON_APPROVAL" ? "ON_APPROVAL" : "NEXT_INVOICE" })));
  redirect(`/jobs/${jobId}/changes/${co.id}`);
}
export async function updateCoAction(f: FormData) {
  const { co, back } = await coCtx(s(f, "id"));
  await attempt(back, async () => { if (co.status !== "DRAFT") throw new Error("Only drafts can be edited."); });
  await prisma.changeOrder.update({ where: { id: co.id }, data: { title: s(f, "title") || co.title, reason: opt(f, "reason"), scheduleImpactDays: n(f, "days"), billing: s(f, "billing") === "ON_APPROVAL" ? "ON_APPROVAL" : "NEXT_INVOICE" } });
  revalidatePath(back);
}
export async function coAddAssemblyAction(f: FormData) {
  const { user, co, back } = await coCtx(s(f, "id"));
  const a = await prisma.assembly.findFirstOrThrow({ where: { id: s(f, "assemblyId"), orgId: user.orgId }, include: { inputs: true } });
  const inputs: Record<string, number> = {};
  for (const i of a.inputs) if (s(f, `in_${i.key}`) !== "") inputs[i.key] = n(f, `in_${i.key}`);
  await attempt(back, () => prisma.$transaction((tx) => coAddAssembly(tx, co.id, a.id, inputs, s(f, "section") || "Change")));
  revalidatePath(back);
}
export async function coAddItemAction(f: FormData) {
  const { co, back } = await coCtx(s(f, "id"));
  await attempt(back, () => prisma.$transaction((tx) => coAddItem(tx, co.id, s(f, "itemId"), n(f, "quantity") || 1, s(f, "section") || "Change")));
  revalidatePath(back);
}
export async function coAddMiscAction(f: FormData) {
  const { co, back } = await coCtx(s(f, "id"));
  await attempt(back, () => prisma.$transaction((tx) => coAddMisc(tx, co.id, { description: s(f, "description") || "Misc.", type: s(f, "type") || "OTHER", quantity: n(f, "quantity") || 1, unit: s(f, "unit") || "ls", unitCostCents: toCents(s(f, "unitCost") || "0"), markupBps: pctToBps(s(f, "markup") || "0") })));
  revalidatePath(back);
}
export async function coRemoveLineAction(f: FormData) {
  const { co, back } = await coCtx(s(f, "id"));
  await attempt(back, () => prisma.$transaction((tx) => coRemoveBaselineLine(tx, co.id, s(f, "lineId"), s(f, "pct") ? n(f, "pct") / 100 : 1)));
  revalidatePath(back);
}
export async function coDeleteLineAction(f: FormData) {
  const { co, back } = await coCtx(s(f, "id"));
  if (co.status === "DRAFT") await prisma.changeOrderLine.deleteMany({ where: { id: s(f, "lineId"), changeOrderId: co.id } });
  revalidatePath(back);
}
export async function sendCoAction(f: FormData) {
  const { co, back, a } = await coCtx(s(f, "id"));
  await attempt(back, () => prisma.$transaction((tx) => sendChangeOrder(tx, a, co.id)));
  revalidatePath(back);
}
/** In-person approval recorded by staff (e.g. client signed on the foreman's tablet). */
export async function approveCoInternalAction(f: FormData) {
  const { co, back, a, user } = await coCtx(s(f, "id"));
  need(["OWNER", "PM"].includes(user.role));
  const r = await attempt(back, () => prisma.$transaction((tx) => approveChangeOrder(tx, co.id, { actor: a }), { timeout: 30000 }));
  if (r.invoiceId) await syncSafe(() => syncInvoice(prisma, a.orgId, r.invoiceId!));
  revalidatePath(back);
}
export async function voidCoAction(f: FormData) {
  const { co, back } = await coCtx(s(f, "id"));
  if (["DRAFT", "SENT"].includes(co.status)) await prisma.changeOrder.update({ where: { id: co.id }, data: { status: "VOID" } });
  revalidatePath(back);
}
