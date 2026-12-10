"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { audit } from "@/lib/audit";
import { createJob, transitionJob, addAssemblyLine, addItemLine, updateAssemblyInputs } from "@/lib/services";
import { canEditCatalog, canEditEstimate, canManageGuests, canManageJobs, canViewJob, hasJobScope } from "@/lib/permissions";
import { toCents, pctToBps } from "@/lib/money";
import type { Stage, LostReason } from "@/lib/lifecycle";
import { evaluateFormula, formulaVariables } from "@/lib/formula";
import { UPLOAD_DIR } from "@/lib/uploads";

const D = (n: number) => new Prisma.Decimal(n);
const s = (f: FormData, k: string) => (f.get(k) as string | null)?.trim() ?? "";
const n = (f: FormData, k: string) => { const v = Number(s(f, k)); if (!Number.isFinite(v)) throw new Error(`${k} must be a number`); return v; };
const opt = (f: FormData, k: string) => s(f, k) || null;
const fail = (to: string, msg: string): never => redirect(`${to}${to.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}`);

async function ctx() {
  const user = await requireUser();
  return { user, actor: toActor(user) };
}

// ───────── Session ─────────
export async function signIn(f: FormData) {
  (await cookies()).set("gw_user", s(f, "userId"), { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/");
}
export async function signOut() {
  (await cookies()).delete("gw_user");
  redirect("/login");
}

// ───────── Clients ─────────
export async function createClientAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canManageJobs(actor)) throw new Error("Not allowed");
  const client = await prisma.$transaction(async (tx) => {
    const c = await tx.client.create({ data: { orgId: user.orgId, name: s(f, "name"), email: opt(f, "email"), phone: opt(f, "phone"), notes: opt(f, "notes") } });
    if (s(f, "street")) await tx.property.create({ data: { clientId: c.id, label: opt(f, "label") ?? "Home", street: s(f, "street"), city: s(f, "city"), state: s(f, "state"), zip: s(f, "zip") } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "Client", entityId: c.id, action: "create", data: { name: c.name } });
    return c;
  });
  redirect(`/clients/${client.id}`);
}

export async function addPropertyAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canManageJobs(actor)) throw new Error("Not allowed");
  const clientId = s(f, "clientId");
  await prisma.client.findFirstOrThrow({ where: { id: clientId, orgId: user.orgId } });
  await prisma.property.create({ data: { clientId, label: opt(f, "label"), street: s(f, "street"), city: s(f, "city"), state: s(f, "state"), zip: s(f, "zip"), notes: opt(f, "notes") } });
  revalidatePath(`/clients/${clientId}`);
}

// ───────── Jobs ─────────
export async function createJobAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canManageJobs(actor)) throw new Error("Not allowed");
  const propertyId = s(f, "propertyId");
  const prop = await prisma.property.findFirstOrThrow({ where: { id: propertyId, client: { orgId: user.orgId } } });
  const job = await createJob(prisma, { id: user.id, orgId: user.orgId }, {
    name: s(f, "name"), jobType: s(f, "jobType"), clientId: prop.clientId, propertyId,
    salespersonId: opt(f, "salespersonId"), source: (s(f, "source") || "OTHER") as never, sourceDetail: opt(f, "sourceDetail"),
    budgetLowCents: s(f, "budgetLow") ? toCents(s(f, "budgetLow")) : null, budgetHighCents: s(f, "budgetHigh") ? toCents(s(f, "budgetHigh")) : null,
    desiredTiming: opt(f, "desiredTiming"), description: opt(f, "description"),
    decisionMakerPresent: s(f, "decisionMakerPresent") ? s(f, "decisionMakerPresent") === "yes" : null,
    inServiceArea: s(f, "inServiceArea") ? s(f, "inServiceArea") === "yes" : null,
  });
  redirect(`/jobs/${job.id}`);
}

export async function updateJobTeamAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canManageJobs(actor)) throw new Error("Not allowed");
  const jobId = s(f, "jobId");
  const before = await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const data = { salespersonId: opt(f, "salespersonId"), designerId: opt(f, "designerId") };
  await prisma.$transaction(async (tx) => {
    await tx.job.update({ where: { id: jobId }, data });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "Job", entityId: jobId, jobId, action: "update_team", data: { before: { salespersonId: before.salespersonId, designerId: before.designerId }, after: data } });
  });
  revalidatePath(`/jobs/${jobId}`);
}

export async function transitionAction(f: FormData) {
  const { user, actor } = await ctx();
  const jobId = s(f, "jobId");
  if (!canManageJobs(actor)) throw new Error("Not allowed");
  try {
    await transitionJob(prisma, { id: user.id, orgId: user.orgId }, jobId, s(f, "to") as Stage, { reason: opt(f, "reason"), lostReason: (opt(f, "lostReason") as LostReason | null) });
  } catch (e) {
    fail(`/jobs/${jobId}`, (e as Error).message);
  }
  revalidatePath(`/jobs/${jobId}`);
  redirect(`/jobs/${jobId}`);
}

// ───────── Attachments & comments ─────────
const MAX_UPLOAD = 25 * 1024 * 1024;

export async function uploadAttachmentAction(f: FormData) {
  const { user, actor } = await ctx();
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  if (!canViewJob(actor, jobId) || !hasJobScope(actor, jobId, "UPLOAD_FILES")) throw new Error("Not allowed");
  const files = f.getAll("file").filter((x): x is File => x instanceof File && x.size > 0);
  if (!files.length) fail(`/jobs/${jobId}`, "Choose a file to upload.");
  await mkdir(UPLOAD_DIR, { recursive: true });
  for (const file of files) {
    if (file.size > MAX_UPLOAD) fail(`/jobs/${jobId}`, `${file.name} is over 25 MB.`);
    const key = `${randomUUID()}${path.extname(file.name).replace(/[^.\w]/g, "").slice(0, 10)}`;
    await writeFile(path.join(UPLOAD_DIR, key), Buffer.from(await file.arrayBuffer()));
    await prisma.$transaction(async (tx) => {
      const a = await tx.attachment.create({ data: { jobId, uploaderId: user.id, kind: (s(f, "kind") || "OTHER") as never, filename: file.name.slice(0, 200), mime: file.type || "application/octet-stream", sizeBytes: file.size, storageKey: key } });
      await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "Attachment", entityId: a.id, jobId, action: "upload", data: { filename: a.filename, kind: a.kind } });
    });
  }
  revalidatePath(`/jobs/${jobId}`);
}

export async function addCommentAction(f: FormData) {
  const { user, actor } = await ctx();
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  if (!canViewJob(actor, jobId) || !hasJobScope(actor, jobId, "COMMENT")) throw new Error("Not allowed");
  if (!s(f, "body")) return;
  await prisma.comment.create({ data: { jobId, authorId: user.id, body: s(f, "body") } });
  revalidatePath(`/jobs/${jobId}`);
}

// ───────── Guests ─────────
export async function grantGuestAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canManageGuests(actor)) throw new Error("Not allowed");
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  let guestId = s(f, "userId");
  if (!guestId) {
    const email = s(f, "email").toLowerCase();
    if (!email) fail(`/jobs/${jobId}`, "Pick a guest or enter an email.");
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.role !== "GUEST") fail(`/jobs/${jobId}`, "That email belongs to a team member.");
    guestId = existing?.id ?? (await prisma.user.create({ data: { orgId: user.orgId, email, name: s(f, "name") || email, role: "GUEST", title: opt(f, "title") ?? "Guest" } })).id;
  }
  const scopes = f.getAll("scopes") as ("VIEW_SCOPE" | "UPLOAD_FILES" | "COMMENT" | "VIEW_SCHEDULE")[];
  await prisma.$transaction(async (tx) => {
    const g = await tx.guestGrant.upsert({ where: { userId_jobId: { userId: guestId, jobId } }, create: { userId: guestId, jobId, scopes }, update: { scopes, revokedAt: null } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "GuestGrant", entityId: g.id, jobId, action: "grant", data: { guestId, scopes } });
  });
  revalidatePath(`/jobs/${jobId}`);
}

export async function revokeGuestAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canManageGuests(actor)) throw new Error("Not allowed");
  const g = await prisma.guestGrant.findFirstOrThrow({ where: { id: s(f, "grantId"), job: { orgId: user.orgId } } });
  await prisma.$transaction(async (tx) => {
    await tx.guestGrant.update({ where: { id: g.id }, data: { revokedAt: new Date() } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "GuestGrant", entityId: g.id, jobId: g.jobId, action: "revoke" });
  });
  revalidatePath(`/jobs/${g.jobId}`);
}

// ───────── Settings ─────────
export async function updateOrgAction(f: FormData) {
  const { user } = await ctx();
  if (user.role !== "OWNER") throw new Error("Only the owner can change settings");
  const target = pctToBps(s(f, "targetMargin"));
  await prisma.$transaction(async (tx) => {
    await tx.organization.update({ where: { id: user.orgId }, data: { targetMarginBps: target, name: s(f, "name") || undefined } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "Organization", entityId: user.orgId, action: "update", data: { targetMarginBps: target } });
  });
  revalidatePath("/settings");
}

// ───────── Catalog ─────────
export async function saveItemAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const id = opt(f, "id");
  const data = {
    name: s(f, "name"), sku: opt(f, "sku"), type: s(f, "type") as never, category: s(f, "category"), estUnit: s(f, "estUnit"), purchaseUnit: s(f, "purchaseUnit"),
    purchaseIncrement: D(n(f, "purchaseIncrement") || 1), unitCostCents: toCents(s(f, "unitCost")), markupBps: pctToBps(s(f, "markup")),
    preferredVendorId: opt(f, "preferredVendorId"), notes: opt(f, "notes"),
  };
  const item = await prisma.$transaction(async (tx) => {
    const before = id ? await tx.catalogItem.findFirstOrThrow({ where: { id, orgId: user.orgId } }) : null;
    const it = id ? await tx.catalogItem.update({ where: { id }, data }) : await tx.catalogItem.create({ data: { ...data, orgId: user.orgId } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "CatalogItem", entityId: it.id, action: id ? "update" : "create", data: { before: before && { unitCostCents: before.unitCostCents, markupBps: before.markupBps }, after: { unitCostCents: it.unitCostCents, markupBps: it.markupBps } } });
    return it;
  });
  redirect(`/catalog/${item.id}`);
}

export async function addVendorPriceAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const itemId = s(f, "itemId");
  const item = await prisma.catalogItem.findFirstOrThrow({ where: { id: itemId, orgId: user.orgId } });
  await prisma.$transaction(async (tx) => {
    const p = await tx.vendorPrice.create({ data: { itemId, vendorId: s(f, "vendorId"), unit: s(f, "unit") || item.purchaseUnit, costCents: toCents(s(f, "cost")) } });
    if (s(f, "makePreferred")) await tx.catalogItem.update({ where: { id: itemId }, data: { preferredVendorId: p.vendorId } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "VendorPrice", entityId: p.id, action: "create", data: { itemId, vendorId: p.vendorId, costCents: p.costCents, unit: p.unit } });
  });
  revalidatePath(`/catalog/${itemId}`);
}

export async function applyVendorCostAction(f: FormData) {
  // set the item's default cost (per est unit) from a converted vendor price
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const itemId = s(f, "itemId");
  const cents = Number(s(f, "cents"));
  await prisma.$transaction(async (tx) => {
    const before = await tx.catalogItem.findFirstOrThrow({ where: { id: itemId, orgId: user.orgId } });
    await tx.catalogItem.update({ where: { id: itemId }, data: { unitCostCents: cents } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "CatalogItem", entityId: itemId, action: "apply_vendor_cost", data: { before: before.unitCostCents, after: cents } });
  });
  revalidatePath(`/catalog/${itemId}`);
}

export async function addConversionAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const itemId = s(f, "itemId");
  await prisma.catalogItem.findFirstOrThrow({ where: { id: itemId, orgId: user.orgId } });
  const factor = n(f, "factor");
  if (!(factor > 0)) fail(`/catalog/${itemId}`, "Factor must be greater than zero.");
  await prisma.unitConversion.upsert({
    where: { itemId_fromUnit_toUnit: { itemId, fromUnit: s(f, "fromUnit"), toUnit: s(f, "toUnit") } },
    create: { itemId, fromUnit: s(f, "fromUnit"), toUnit: s(f, "toUnit"), factor: D(factor), note: opt(f, "note") },
    update: { factor: D(factor), note: opt(f, "note") },
  });
  revalidatePath(`/catalog/${itemId}`);
}

export async function deleteConversionAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const c = await prisma.unitConversion.findFirstOrThrow({ where: { id: s(f, "id"), item: { orgId: user.orgId } } });
  await prisma.unitConversion.delete({ where: { id: c.id } });
  revalidatePath(`/catalog/${c.itemId}`);
}

export async function createVendorAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  await prisma.vendor.create({ data: { orgId: user.orgId, name: s(f, "name"), email: opt(f, "email"), phone: opt(f, "phone") } });
  revalidatePath("/catalog");
}

// ───────── Assemblies ─────────
async function checkFormula(assemblyId: string, formula: string, extraKey?: string) {
  const inputs = await prisma.assemblyInput.findMany({ where: { assemblyId } });
  const vars = Object.fromEntries(inputs.map((i) => [i.key, Number(i.defaultValue)]));
  if (extraKey) vars[extraKey] = 1;
  const unknown = formulaVariables(formula).filter((v) => !(v in vars));
  if (unknown.length) return `Unknown input(s): ${unknown.join(", ")}`;
  try { evaluateFormula(formula, vars); } catch (e) { return (e as Error).message; }
  return null;
}

export async function createAssemblyAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const a = await prisma.assembly.create({
    data: { orgId: user.orgId, name: s(f, "name"), category: s(f, "category") || "General", primaryUnit: s(f, "primaryUnit") || "sqft", description: opt(f, "description"),
      inputs: { create: [{ key: s(f, "primaryKey") || "area", label: s(f, "primaryLabel") || "Area", unit: s(f, "primaryUnit") || "sqft", defaultValue: D(100), sort: 0 }] } },
  });
  redirect(`/assemblies/${a.id}`);
}

export async function addAssemblyInputAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const assemblyId = s(f, "assemblyId");
  await prisma.assembly.findFirstOrThrow({ where: { id: assemblyId, orgId: user.orgId } });
  const key = s(f, "key");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) fail(`/assemblies/${assemblyId}`, "Input key must be letters, digits and underscores, starting with a letter.");
  const count = await prisma.assemblyInput.count({ where: { assemblyId } });
  await prisma.assemblyInput.create({ data: { assemblyId, key, label: s(f, "label") || key, unit: opt(f, "unit"), defaultValue: D(n(f, "defaultValue")), sort: count } });
  revalidatePath(`/assemblies/${assemblyId}`);
}

export async function addComponentAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const assemblyId = s(f, "assemblyId");
  await prisma.assembly.findFirstOrThrow({ where: { id: assemblyId, orgId: user.orgId } });
  const formula = s(f, "qtyFormula");
  const err = await checkFormula(assemblyId, formula);
  if (err) fail(`/assemblies/${assemblyId}`, err);
  const count = await prisma.assemblyComponent.count({ where: { assemblyId } });
  await prisma.assemblyComponent.create({ data: { assemblyId, itemId: s(f, "itemId"), qtyFormula: formula, wasteBps: pctToBps(s(f, "waste") || "0"), sort: count } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "Assembly", entityId: assemblyId, action: "add_component", data: { itemId: s(f, "itemId"), formula } });
  revalidatePath(`/assemblies/${assemblyId}`);
}

export async function updateComponentAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const c = await prisma.assemblyComponent.findFirstOrThrow({ where: { id: s(f, "id"), assembly: { orgId: user.orgId } } });
  const formula = s(f, "qtyFormula");
  const err = await checkFormula(c.assemblyId, formula);
  if (err) fail(`/assemblies/${c.assemblyId}`, err);
  await prisma.assemblyComponent.update({ where: { id: c.id }, data: { qtyFormula: formula, wasteBps: pctToBps(s(f, "waste") || "0") } });
  await audit(prisma, { orgId: user.orgId, actorId: user.id, entity: "Assembly", entityId: c.assemblyId, action: "update_component", data: { before: { f: c.qtyFormula, w: c.wasteBps }, after: { f: formula } } });
  revalidatePath(`/assemblies/${c.assemblyId}`);
}

export async function deleteComponentAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditCatalog(actor)) throw new Error("Not allowed");
  const c = await prisma.assemblyComponent.findFirstOrThrow({ where: { id: s(f, "id"), assembly: { orgId: user.orgId } } });
  await prisma.assemblyComponent.delete({ where: { id: c.id } });
  revalidatePath(`/assemblies/${c.assemblyId}`);
}

// ───────── Estimates ─────────
async function estCtx(estimateId: string) {
  const { user, actor } = await ctx();
  if (!canEditEstimate(actor)) throw new Error("Not allowed");
  const est = await prisma.estimate.findFirstOrThrow({ where: { id: estimateId, job: { orgId: user.orgId } } });
  if (est.status === "LOCKED") fail(`/jobs/${est.jobId}/estimates/${est.id}`, "This estimate is locked. Duplicate it to make changes.");
  return { user, est, c: { orgId: user.orgId, actorId: user.id, jobId: est.jobId }, back: `/jobs/${est.jobId}/estimates/${est.id}` };
}

export async function createEstimateAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditEstimate(actor)) throw new Error("Not allowed");
  const jobId = s(f, "jobId");
  await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: user.orgId } });
  const count = await prisma.estimate.count({ where: { jobId } });
  const est = await prisma.$transaction(async (tx) => {
    const e = await tx.estimate.create({ data: { jobId, name: `Estimate v${count + 1}`, version: count + 1, isPrimary: count === 0, sections: { create: [{ name: "Base scope", sort: 0 }] } } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "Estimate", entityId: e.id, jobId, action: "create" });
    return e;
  });
  redirect(`/jobs/${jobId}/estimates/${est.id}`);
}

export async function duplicateEstimateAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditEstimate(actor)) throw new Error("Not allowed");
  const src = await prisma.estimate.findFirstOrThrow({ where: { id: s(f, "estimateId"), job: { orgId: user.orgId } }, include: { options: true, sections: { include: { lines: true } } } });
  const count = await prisma.estimate.count({ where: { jobId: src.jobId } });
  const est = await prisma.$transaction(async (tx) => {
    const e = await tx.estimate.create({ data: { jobId: src.jobId, name: `Estimate v${count + 1}`, version: count + 1, notes: src.notes } });
    const optMap = new Map<string, string>();
    for (const o of src.options) optMap.set(o.id, (await tx.estimateOption.create({ data: { estimateId: e.id, name: o.name, kind: o.kind, groupKey: o.groupKey, description: o.description, sort: o.sort } })).id);
    for (const sec of src.sections) {
      const ns = await tx.estimateSection.create({ data: { estimateId: e.id, name: sec.name, scopeNote: sec.scopeNote, sort: sec.sort, optionId: sec.optionId ? optMap.get(sec.optionId) : null } });
      const lineMap = new Map<string, string>();
      const ordered = [...sec.lines.filter((l) => !l.parentLineId), ...sec.lines.filter((l) => l.parentLineId)];
      for (const l of ordered) {
        const { id, sectionId: _s, parentLineId, inputs, ...rest } = l;
        void _s;
        const nl = await tx.estimateLine.create({ data: { ...rest, inputs: inputs ?? undefined, sectionId: ns.id, parentLineId: parentLineId ? lineMap.get(parentLineId) : null } });
        lineMap.set(id, nl.id);
      }
    }
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "Estimate", entityId: e.id, jobId: src.jobId, action: "duplicate", data: { from: src.id } });
    return e;
  });
  redirect(`/jobs/${src.jobId}/estimates/${est.id}`);
}

export async function setPrimaryEstimateAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditEstimate(actor)) throw new Error("Not allowed");
  const est = await prisma.estimate.findFirstOrThrow({ where: { id: s(f, "estimateId"), job: { orgId: user.orgId } } });
  await prisma.$transaction([
    prisma.estimate.updateMany({ where: { jobId: est.jobId }, data: { isPrimary: false } }),
    prisma.estimate.update({ where: { id: est.id }, data: { isPrimary: true } }),
  ]);
  revalidatePath(`/jobs/${est.jobId}`);
}

export async function lockEstimateAction(f: FormData) {
  const { user, actor } = await ctx();
  if (!canEditEstimate(actor)) throw new Error("Not allowed");
  const est = await prisma.estimate.findFirstOrThrow({ where: { id: s(f, "estimateId"), job: { orgId: user.orgId } } });
  await prisma.$transaction(async (tx) => {
    await tx.estimate.update({ where: { id: est.id }, data: { status: "LOCKED", lockedAt: new Date() } });
    await audit(tx, { orgId: user.orgId, actorId: user.id, entity: "Estimate", entityId: est.id, jobId: est.jobId, action: "lock" });
  });
  revalidatePath(`/jobs/${est.jobId}/estimates/${est.id}`);
}

export async function addSectionAction(f: FormData) {
  const { est, back } = await estCtx(s(f, "estimateId"));
  const count = await prisma.estimateSection.count({ where: { estimateId: est.id } });
  await prisma.estimateSection.create({ data: { estimateId: est.id, name: s(f, "name") || `Area ${count + 1}`, optionId: opt(f, "optionId"), sort: count } });
  revalidatePath(back);
}

export async function updateSectionAction(f: FormData) {
  const sec = await prisma.estimateSection.findUniqueOrThrow({ where: { id: s(f, "sectionId") } });
  const { back } = await estCtx(sec.estimateId);
  await prisma.estimateSection.update({ where: { id: sec.id }, data: { name: s(f, "name") || sec.name, optionId: opt(f, "optionId"), scopeNote: opt(f, "scopeNote") } });
  revalidatePath(back);
}

export async function deleteSectionAction(f: FormData) {
  const sec = await prisma.estimateSection.findUniqueOrThrow({ where: { id: s(f, "sectionId") }, include: { lines: true } });
  const { c, back } = await estCtx(sec.estimateId);
  await prisma.$transaction(async (tx) => {
    await tx.estimateLine.deleteMany({ where: { sectionId: sec.id, parentLineId: { not: null } } });
    await tx.estimateSection.delete({ where: { id: sec.id } });
    await audit(tx, { ...c, entity: "EstimateSection", entityId: sec.id, action: "delete", data: { name: sec.name, lines: sec.lines.length } });
  });
  revalidatePath(back);
}

export async function addOptionAction(f: FormData) {
  const { est, back } = await estCtx(s(f, "estimateId"));
  const count = await prisma.estimateOption.count({ where: { estimateId: est.id } });
  await prisma.estimateOption.create({ data: { estimateId: est.id, name: s(f, "name"), kind: s(f, "kind") as never, groupKey: opt(f, "groupKey"), sort: count } });
  revalidatePath(back);
}

export async function deleteOptionAction(f: FormData) {
  const o = await prisma.estimateOption.findUniqueOrThrow({ where: { id: s(f, "optionId") } });
  const { back } = await estCtx(o.estimateId);
  await prisma.estimateOption.delete({ where: { id: o.id } }); // sections fall back to base scope
  revalidatePath(back);
}

async function sectionCtx(sectionId: string) {
  const sec = await prisma.estimateSection.findUniqueOrThrow({ where: { id: sectionId } });
  const r = await estCtx(sec.estimateId);
  const sort = await prisma.estimateLine.count({ where: { sectionId, parentLineId: null } });
  return { ...r, sec, sort };
}

export async function addAssemblyToSectionAction(f: FormData) {
  const { c, back, sec, sort } = await sectionCtx(s(f, "sectionId"));
  const assemblyId = s(f, "assemblyId");
  const a = await prisma.assembly.findFirstOrThrow({ where: { id: assemblyId, orgId: c.orgId }, include: { inputs: true } });
  const inputs: Record<string, number> = {};
  for (const i of a.inputs) if (s(f, `in_${i.key}`) !== "") inputs[i.key] = n(f, `in_${i.key}`);
  try { await addAssemblyLine(prisma, c, sec.id, assemblyId, inputs, sort); } catch (e) { fail(back, (e as Error).message); }
  revalidatePath(back);
}

export async function addItemToSectionAction(f: FormData) {
  const { c, back, sec, sort } = await sectionCtx(s(f, "sectionId"));
  const itemId = s(f, "itemId");
  if (!itemId) fail(back, "Pick a catalog item.");
  await prisma.catalogItem.findFirstOrThrow({ where: { id: itemId, orgId: c.orgId } });
  await addItemLine(prisma, c, sec.id, itemId, n(f, "quantity") || 1, sort);
  revalidatePath(back);
}

export async function addMiscLineAction(f: FormData) {
  const { c, back, sec, sort } = await sectionCtx(s(f, "sectionId"));
  const line = await prisma.estimateLine.create({
    data: { sectionId: sec.id, description: s(f, "description") || "Misc.", type: (s(f, "type") || "OTHER") as never, quantity: D(n(f, "quantity") || 1), unit: s(f, "unit") || "ls", unitCostCents: toCents(s(f, "unitCost") || "0"), markupBps: pctToBps(s(f, "markup") || "0"), sort },
  });
  await audit(prisma, { ...c, entity: "EstimateLine", entityId: line.id, action: "add_misc", data: { description: line.description } });
  revalidatePath(back);
}

export async function updateLineAction(f: FormData) {
  const line = await prisma.estimateLine.findUniqueOrThrow({ where: { id: s(f, "lineId") }, include: { section: true } });
  const { c, back } = await estCtx(line.section.estimateId);
  const data = {
    quantity: D(n(f, "quantity")), unitCostCents: toCents(s(f, "unitCost")), markupBps: pctToBps(s(f, "markup")), wasteBps: pctToBps(s(f, "waste") || "0"),
    description: s(f, "description") || line.description,
  };
  await prisma.$transaction(async (tx) => {
    await tx.estimateLine.update({ where: { id: line.id }, data });
    await audit(tx, { ...c, entity: "EstimateLine", entityId: line.id, action: "update", data: { before: { q: Number(line.quantity), cost: line.unitCostCents, markup: line.markupBps, waste: line.wasteBps }, after: { q: Number(data.quantity), cost: data.unitCostCents, markup: data.markupBps, waste: data.wasteBps } } });
  });
  revalidatePath(back);
}

export async function updateInputsAction(f: FormData) {
  const line = await prisma.estimateLine.findUniqueOrThrow({ where: { id: s(f, "lineId") }, include: { section: true, assembly: { include: { inputs: true } } } });
  const { c, back } = await estCtx(line.section.estimateId);
  const inputs: Record<string, number> = {};
  for (const i of line.assembly?.inputs ?? []) inputs[i.key] = n(f, `in_${i.key}`);
  try { await updateAssemblyInputs(prisma, c, line.id, inputs); } catch (e) { fail(back, (e as Error).message); }
  revalidatePath(back);
}

export async function setSectionMarkupAction(f: FormData) {
  // bulk edit: set markup on every leaf line in a section, optionally only one cost type
  const sec = await prisma.estimateSection.findUniqueOrThrow({ where: { id: s(f, "sectionId") } });
  const { c, back } = await estCtx(sec.estimateId);
  const type = opt(f, "type");
  const markupBps = pctToBps(s(f, "markup"));
  const res = await prisma.estimateLine.updateMany({ where: { sectionId: sec.id, children: { none: {} }, ...(type ? { type: type as never } : {}) }, data: { markupBps } });
  await audit(prisma, { ...c, entity: "EstimateSection", entityId: sec.id, action: "bulk_markup", data: { type, markupBps, lines: res.count } });
  revalidatePath(back);
}

export async function deleteLineAction(f: FormData) {
  const line = await prisma.estimateLine.findUniqueOrThrow({ where: { id: s(f, "lineId") }, include: { section: true } });
  const { c, back } = await estCtx(line.section.estimateId);
  await prisma.$transaction(async (tx) => {
    await tx.estimateLine.delete({ where: { id: line.id } });
    await audit(tx, { ...c, entity: "EstimateLine", entityId: line.id, action: "delete", data: { description: line.description, q: Number(line.quantity) } });
  });
  revalidatePath(back);
}
