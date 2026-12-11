"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import "@/lib/closeout";
import { s, opt, n, ctx, need, attempt, fail } from "./util";
import { canManageJobs, canEditEstimate, hasJobScope, canViewJob } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { approveDesign, createProposal, sendProposal, type TakeoffArea } from "@/lib/sell";
import { createJob } from "@/lib/services";
import { toCents } from "@/lib/money";
import type { ScheduleRow } from "@/lib/billing";
import { CHECKLIST } from "@/lib/constants";

// ── Follow-ups ──
export async function addFollowUpAction(f: FormData) {
  const { user, actor } = await ctx(); need(canManageJobs(actor));
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  await prisma.followUp.create({ data: { jobId, ownerId: opt(f, "ownerId") ?? user.id, dueAt: new Date(s(f, "dueAt") || Date.now()), note: s(f, "note") || "Follow up" } });
  revalidatePath(`/jobs/${jobId}/sell`); revalidatePath("/pipeline");
}
export async function completeFollowUpAction(f: FormData) {
  const { user } = await ctx();
  const fu = await prisma.followUp.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  await prisma.followUp.update({ where: { id: fu.id }, data: { doneAt: new Date() } });
  revalidatePath(`/jobs/${fu.jobId}/sell`); revalidatePath("/pipeline");
}

// ── Site visits ──
export async function saveSiteVisitAction(f: FormData) {
  const { user, actor } = await ctx(); need(canManageJobs(actor));
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const checklist = Object.fromEntries(CHECKLIST.map(([k]) => [k, f.get(`c_${k}`) === "on"]));
  const measurements = [0, 1, 2, 3, 4, 5].map((i) => ({ label: s(f, `m_label_${i}`), value: Number(s(f, `m_value_${i}`)), unit: s(f, `m_unit_${i}`) })).filter((m) => m.label && Number.isFinite(m.value));
  const data = { scheduledAt: new Date(s(f, "scheduledAt") || Date.now()), assignedToId: opt(f, "assignedToId"), checklist, measurements, clientWishes: opt(f, "clientWishes"), budgetNotes: opt(f, "budgetNotes"), notes: opt(f, "notes"), completedAt: f.get("completed") === "on" ? new Date() : null };
  const id = opt(f, "id");
  const v = id ? await prisma.siteVisit.update({ where: { id }, data }) : await prisma.siteVisit.create({ data: { ...data, jobId } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "SiteVisit", entityId: v.id, jobId, action: id ? "update" : "create" });
  revalidatePath(`/jobs/${jobId}/sell`);
}

// ── Design ──
export async function createDesignTaskAction(f: FormData) {
  const { user, actor } = await ctx(); need(canManageJobs(actor));
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  await prisma.designTask.create({ data: { jobId, title: s(f, "title") || "Design", brief: opt(f, "brief"), assigneeId: opt(f, "assigneeId"), dueAt: s(f, "dueAt") ? new Date(s(f, "dueAt")) : null } });
  revalidatePath(`/jobs/${jobId}/sell`); revalidatePath("/design");
}
const ORDER = ["BRIEF", "CONCEPT", "REVISIONS", "APPROVED"] as const;
export async function moveDesignTaskAction(f: FormData) {
  const { user, actor } = await ctx();
  const t = await prisma.designTask.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  need(canManageJobs(actor) || hasJobScope(actor, t.jobId, "UPLOAD_FILES"));
  const to = s(f, "to") as (typeof ORDER)[number];
  if (to === "APPROVED") fail(`/jobs/${t.jobId}/sell`, "Use Approve design so the takeoff becomes the estimate.");
  await prisma.designTask.update({ where: { id: t.id }, data: { status: to } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "DesignTask", entityId: t.id, jobId: t.jobId, action: "move", data: { from: t.status, to } });
  revalidatePath(`/jobs/${t.jobId}/sell`); revalidatePath("/design");
}
export async function saveTakeoffAction(f: FormData) {
  const { user, actor } = await ctx();
  const t = await prisma.designTask.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  need(canManageJobs(actor) || hasJobScope(actor, t.jobId, "UPLOAD_FILES"));
  if (t.status === "APPROVED") fail(`/jobs/${t.jobId}/sell`, "Design is approved; edit the estimate instead.");
  const takeoff = ((t.takeoff ?? []) as TakeoffArea[]).slice();
  const del = opt(f, "delete");
  if (del != null) takeoff.splice(Number(del), 1);
  else {
    const assemblyId = s(f, "assemblyId");
    const a = await prisma.assembly.findFirstOrThrow({ where: { id: assemblyId, orgId: user.orgId }, include: { inputs: true } });
    const inputs: Record<string, number> = {};
    for (const i of a.inputs) if (s(f, `in_${i.key}`) !== "") inputs[i.key] = n(f, `in_${i.key}`);
    takeoff.push({ section: s(f, "section") || a.name, assemblyId, inputs });
  }
  await prisma.designTask.update({ where: { id: t.id }, data: { takeoff } });
  revalidatePath(`/jobs/${t.jobId}/sell`);
}
export async function approveDesignAction(f: FormData) {
  const { user, actor, a } = await ctx(); need(canManageJobs(actor) && actor.role !== "GUEST");
  const t = await prisma.designTask.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  const estId = await attempt(`/jobs/${t.jobId}/sell`, () => prisma.$transaction((tx) => approveDesign(tx, a, t.id), { timeout: 30000 }));
  redirect(estId ? `/jobs/${t.jobId}/estimates/${estId}` : `/jobs/${t.jobId}/sell`);
}
export async function attachDesignFileAction(f: FormData) {
  // link an uploaded job file to a design task as the next version
  const { user, actor } = await ctx();
  const t = await prisma.designTask.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  need(canViewJob(actor, t.jobId) && hasJobScope(actor, t.jobId, "UPLOAD_FILES"));
  const att = await prisma.attachment.findFirstOrThrow({ where: { id: s(f, "attachmentId"), jobId: t.jobId } });
  const v = await prisma.attachment.count({ where: { designTaskId: t.id } });
  await prisma.attachment.update({ where: { id: att.id }, data: { designTaskId: t.id, version: v + 1, kind: "DESIGN" } });
  if (t.status === "BRIEF") await prisma.designTask.update({ where: { id: t.id }, data: { status: "CONCEPT" } });
  revalidatePath(`/jobs/${t.jobId}/sell`);
}

// ── Proposals ──
export async function createProposalAction(f: FormData) {
  const { user, actor, a } = await ctx(); need(canEditEstimate(actor));
  const est = await prisma.estimate.findFirstOrThrow({ where: { id: s(f, "estimateId"), job: { orgId: user.orgId } } });
  const back = `/jobs/${est.jobId}/sell`;
  const schedule: ScheduleRow[] = [];
  for (let i = 0; i < 6; i++) {
    if (!s(f, `sched_name_${i}`)) continue;
    schedule.push({ name: s(f, `sched_name_${i}`), kind: s(f, `sched_kind_${i}`) as ScheduleRow["kind"], bps: Math.round(n(f, `sched_pct_${i}`) * 100), trigger: opt(f, `sched_trigger_${i}`) });
  }
  const imageIds = f.getAll("imageIds").map(String);
  await attempt(back, () => prisma.$transaction((tx) => createProposal(tx, a, est.id, { intro: opt(f, "intro"), schedule: schedule.length ? schedule : undefined, imageIds }), { timeout: 20000 }));
  revalidatePath(back); redirect(back);
}
export async function sendProposalAction(f: FormData) {
  const { user, actor, a } = await ctx(); need(canEditEstimate(actor));
  const p = await prisma.proposal.findFirstOrThrow({ where: { id: s(f, "id"), job: { orgId: user.orgId } } });
  await attempt(`/jobs/${p.jobId}/sell`, () => prisma.$transaction((tx) => sendProposal(tx, a, p.id)));
  revalidatePath(`/jobs/${p.jobId}/sell`);
}

// ── Lead import (CSV) ──
export async function importLeadsAction(f: FormData) {
  const { user, actor } = await ctx(); need(canManageJobs(actor));
  const file = f.get("file");
  const text = file instanceof File && file.size > 0 ? await file.text() : s(f, "csv");
  const rows = parseCsv(text);
  if (rows.length < 2) fail("/pipeline/import", "No rows found. The first row must be headers.");
  const head = rows[0].map((h) => h.toLowerCase().trim());
  const col = (r: string[], k: string) => r[head.indexOf(k)]?.trim() ?? "";
  let created = 0;
  for (const r of rows.slice(1)) {
    if (!col(r, "name") || !col(r, "street")) continue;
    const client = await prisma.client.create({ data: { orgId: user.orgId, name: col(r, "name"), email: col(r, "email") || null, phone: col(r, "phone") || null } });
    const prop = await prisma.property.create({ data: { clientId: client.id, street: col(r, "street"), city: col(r, "city"), state: col(r, "state") || "MN", zip: col(r, "zip"), label: "Home" } });
    await createJob(prisma, { id: user.id, orgId: user.orgId }, { name: col(r, "project") || "New project", jobType: col(r, "type") || "Other", clientId: client.id, propertyId: prop.id, source: "IMPORT", sourceDetail: col(r, "source") || "CSV import", description: col(r, "notes") || null, budgetHighCents: col(r, "budget") ? toCents(col(r, "budget")) : null, salespersonId: user.role === "SALES" ? user.id : null });
    created++;
  }
  redirect(`/pipeline?imported=${created}`);
}
function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}
