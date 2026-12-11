"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import "@/lib/closeout";
import { s, opt, n, ctx, need, attempt, fail } from "./util";
import { scheduleBlock, moveBlock, clockIn, clockOut, createPurchaseOrders, receivePurchaseOrder, recordReceipt } from "@/lib/build";
import { audit } from "@/lib/audit";
import { toCents } from "@/lib/money";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { UPLOAD_DIR } from "@/lib/uploads";

const PM = ["OWNER", "PM", "OFFICE"];

export async function scheduleBlockAction(f: FormData) {
  const { user, a } = await ctx(); need(PM.includes(user.role));
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  await attempt(s(f, "back") || `/jobs/${jobId}/build`, () => prisma.$transaction((tx) => scheduleBlock(tx, a, { jobId, crewId: s(f, "crewId"), startDate: new Date(s(f, "startDate")), endDate: new Date(s(f, "endDate") || s(f, "startDate")), taskId: opt(f, "taskId"), note: opt(f, "note") })));
  revalidatePath(`/jobs/${jobId}/build`); revalidatePath("/schedule");
}

export async function moveBlockAction(blockId: string, crewId: string, startDate: string) {
  const { user, a } = await ctx(); need(PM.includes(user.role));
  await prisma.scheduleBlock.findFirstOrThrow({ where: { id: blockId, job: { orgId: user.orgId } } });
  await prisma.$transaction((tx) => moveBlock(tx, a, blockId, crewId, new Date(startDate)));
  revalidatePath("/schedule");
}

export async function deleteBlockAction(f: FormData) {
  const { user } = await ctx(); need(PM.includes(user.role));
  const b = await prisma.scheduleBlock.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  await prisma.scheduleBlock.delete({ where: { id: b.id } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "ScheduleBlock", entityId: b.id, jobId: b.jobId, action: "delete" });
  revalidatePath(`/jobs/${b.jobId}/build`); revalidatePath("/schedule");
}

export async function clockInAction(f: FormData) {
  const { user } = await ctx();
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  await attempt(s(f, "back") || "/crew", () => prisma.$transaction((tx) => clockIn(tx, user.id, jobId, opt(f, "taskId"))));
  revalidatePath("/crew");
}
export async function clockOutAction(f: FormData) {
  const { user } = await ctx();
  await attempt(s(f, "back") || "/crew", () => prisma.$transaction((tx) => clockOut(tx, user.id)));
  revalidatePath("/crew");
}

export async function setTaskStatusAction(f: FormData) {
  const { user } = await ctx(); need(user.role !== "GUEST");
  const t = await prisma.task.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  await prisma.task.update({ where: { id: t.id }, data: { status: s(f, "status") as never } });
  revalidatePath(`/jobs/${t.jobId}/build`); revalidatePath("/crew");
}

export async function dailyLogAction(f: FormData) {
  const { user } = await ctx(); need(user.role !== "GUEST");
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const crew = await prisma.crewMember.findFirst({ where: { userId: user.id } });
  const log = await prisma.dailyLog.create({ data: { jobId, authorId: user.id, crewId: crew?.crewId ?? null, date: new Date(s(f, "date") || new Date().toISOString().slice(0, 10)), weather: opt(f, "weather"), notes: s(f, "notes") || "(no notes)", materialsUsed: opt(f, "materialsUsed"), crewSize: s(f, "crewSize") ? n(f, "crewSize") : null } });
  const files = f.getAll("photos").filter((x): x is File => x instanceof File && x.size > 0);
  if (files.length) await mkdir(UPLOAD_DIR, { recursive: true });
  for (const file of files) {
    if (file.size > 25 * 1024 * 1024) continue;
    const key = `${randomUUID()}${path.extname(file.name).replace(/[^.\w]/g, "").slice(0, 10)}`;
    await writeFile(path.join(UPLOAD_DIR, key), Buffer.from(await file.arrayBuffer()));
    await prisma.attachment.create({ data: { jobId, uploaderId: user.id, kind: "PHOTO", filename: file.name.slice(0, 200), mime: file.type || "application/octet-stream", sizeBytes: file.size, storageKey: key, dailyLogId: log.id } });
  }
  revalidatePath(`/jobs/${jobId}/build`); revalidatePath("/crew");
}

export async function createPOsAction(f: FormData) {
  const { user, a } = await ctx(); need(PM.includes(user.role) || user.role === "ESTIMATOR");
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const pos = await attempt(`/jobs/${jobId}/build`, () => prisma.$transaction((tx) => createPurchaseOrders(tx, a, jobId), { timeout: 30000 }));
  if (!pos.length) fail(`/jobs/${jobId}/build`, "Everything in the contract is already on a purchase order.");
  revalidatePath(`/jobs/${jobId}/build`);
}
export async function setPOStatusAction(f: FormData) {
  const { user, a } = await ctx(); need(PM.includes(user.role));
  const po = await prisma.purchaseOrder.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  const to = s(f, "status");
  if (to === "RECEIVED") await attempt(`/jobs/${po.jobId}/build`, () => prisma.$transaction((tx) => receivePurchaseOrder(tx, a, po.id, { amountCents: s(f, "amount") ? toCents(s(f, "amount")) : undefined })));
  else await prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: to as never, orderedAt: to === "ORDERED" ? new Date() : po.orderedAt } });
  revalidatePath(`/jobs/${po.jobId}/build`);
}
export async function receiptAction(f: FormData) {
  const { user, a } = await ctx(); need(PM.includes(user.role) || user.role === "CREW");
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  await prisma.$transaction((tx) => recordReceipt(tx, a, { jobId, vendorId: opt(f, "vendorId"), amountCents: toCents(s(f, "amount")), description: s(f, "description") || "Receipt", type: (s(f, "type") || "MATERIAL") as never }));
  revalidatePath(`/jobs/${jobId}/build`); revalidatePath(`/jobs/${jobId}/money`);
}
