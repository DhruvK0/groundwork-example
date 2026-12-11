// Sales: follow-ups, proposals, e-signature, contract baseline and deposit.
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { audit } from "./audit";
import { loadEstimate, transitionJobTx, systemActor, addAssemblyLine } from "./services";
import { selectionTotal } from "./estimate-math";
import { laborHours, linesTotals, type Snapshot } from "./contract";
import { createBillingItems, defaultSchedule, invoiceBillingItem, accrueCommissions, billingItemAmounts, type ScheduleRow } from "./billing";
import { generateTasksFromBaseline } from "./build";
import { allocate } from "./billing-math";

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;

export const CONSENT_TEXT = "I agree to use electronic records and signatures for this agreement. I understand my electronic signature is legally binding, the same as a handwritten signature, and that I can request a paper copy.";

// ───────── Design handoff ─────────
export type TakeoffArea = { section: string; assemblyId: string; inputs: Record<string, number> };

/** Approving a design creates the estimate from the designer's takeoff. Nothing is retyped. */
export async function approveDesign(tx: Tx, actor: { id: string; orgId: string }, designTaskId: string) {
  const t = await tx.designTask.findUniqueOrThrow({ where: { id: designTaskId } });
  if (t.status === "APPROVED") throw new Error("Already approved.");
  const takeoff = (t.takeoff ?? []) as TakeoffArea[];
  let estimateId: string | null = null;
  if (takeoff.length) {
    const count = await tx.estimate.count({ where: { jobId: t.jobId } });
    const est = await tx.estimate.create({ data: { jobId: t.jobId, name: `Estimate v${count + 1} (from design)`, version: count + 1, isPrimary: count === 0, notes: `Generated from approved design "${t.title}"` } });
    const bySection = new Map<string, TakeoffArea[]>();
    for (const a of takeoff) bySection.set(a.section, [...(bySection.get(a.section) ?? []), a]);
    let k = 0;
    for (const [name, areas] of bySection) {
      const sec = await tx.estimateSection.create({ data: { estimateId: est.id, name, sort: k++ } });
      for (const [i, a] of areas.entries()) await addAssemblyLine(tx, { orgId: actor.orgId, actorId: actor.id, jobId: t.jobId }, sec.id, a.assemblyId, a.inputs, i);
    }
    estimateId = est.id;
  }
  await tx.designTask.update({ where: { id: t.id }, data: { status: "APPROVED", approvedAt: new Date(), estimateId } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "DesignTask", entityId: t.id, jobId: t.jobId, action: "approve", data: { estimateId, areas: takeoff.length } });
  const job = await tx.job.findUniqueOrThrow({ where: { id: t.jobId } });
  if (job.stage === "DESIGN" && estimateId) await transitionJobTx(tx, actor, t.jobId, "ESTIMATE", { reason: "Design approved; estimate generated" });
  return estimateId;
}

// ───────── Proposals ─────────
export async function createProposal(tx: Tx, actor: { id: string; orgId: string }, estimateId: string, opts: { intro?: string | null; schedule?: ScheduleRow[]; imageIds?: string[] } = {}) {
  const est = await tx.estimate.findUniqueOrThrow({ where: { id: estimateId }, include: { job: { include: { org: true } } } });
  if (est.status !== "LOCKED") await tx.estimate.update({ where: { id: est.id }, data: { status: "LOCKED", lockedAt: new Date() } });
  const agg = await tx.proposal.aggregate({ where: { job: { orgId: actor.orgId } }, _max: { number: true } });
  const schedule = opts.schedule ?? defaultSchedule(est.job.org.depositBps);
  if (schedule.reduce((a, r) => a + r.bps, 0) !== 10000) throw new Error("Payment schedule must add up to 100%.");
  const p = await tx.proposal.create({
    data: {
      jobId: est.jobId, estimateId, number: (agg._max.number ?? 2000) + 1, intro: opts.intro ?? null, terms: est.job.org.proposalTerms ?? DEFAULT_TERMS,
      depositBps: schedule.find((r) => r.kind === "DEPOSIT")?.bps ?? 0, schedule: schedule as unknown as Prisma.InputJsonValue, imageIds: opts.imageIds ?? [],
      validUntil: new Date(Date.now() + 30 * 86400000),
    },
  });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "Proposal", entityId: p.id, jobId: est.jobId, action: "create", data: { number: p.number, estimateId } });
  return p;
}

export const DEFAULT_TERMS = `1. Price is valid for 30 days. 2. Deposit is due at signing to reserve a place on the schedule. 3. Changes to the scope are made by written change order, priced with the same rates as this proposal. 4. Unforeseen subsurface conditions (ledge, buried debris, utilities) are billed as a change order. 5. Workmanship is warranted for the period stated for this job type; plants are warranted for one year when watered as instructed.`;

export async function sendProposal(tx: Tx, actor: { id: string; orgId: string }, proposalId: string, at?: Date) {
  const p = await tx.proposal.findUniqueOrThrow({ where: { id: proposalId }, include: { job: { include: { client: true } } } });
  if (p.status !== "DRAFT") throw new Error("Proposal was already sent.");
  await tx.proposal.updateMany({ where: { jobId: p.jobId, id: { not: p.id }, status: { in: ["SENT", "VIEWED"] } }, data: { status: "SUPERSEDED" } });
  await tx.proposal.update({ where: { id: p.id }, data: { status: "SENT", sentAt: at ?? new Date() } });
  await tx.outboxMessage.create({ data: { orgId: actor.orgId, jobId: p.jobId, to: p.job.client.email ?? "(no email)", subject: `Your proposal for ${p.job.name}`, body: `Review, choose options, sign and pay your deposit online: /p/${p.token}` } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "Proposal", entityId: p.id, jobId: p.jobId, action: "send" });
  if (p.job.stage === "ESTIMATE") await transitionJobTx(tx, actor, p.jobId, "PROPOSAL_SENT", { at });
}

/** The exact content a client sees and signs, for a given option selection. Pure function of DB state. */
export async function proposalDocument(db: Db, proposalId: string, selectedOptionIds: string[]) {
  const p = await db.proposal.findUniqueOrThrow({ where: { id: proposalId }, include: { job: { include: { client: true, property: true, org: true } } } });
  const { est, totals } = await loadEstimate(db, p.estimateId);
  const chosen = est.options.filter((o) => selectedOptionIds.includes(o.id)).map((o) => o.id);
  const total = selectionTotal(totals.base, totals.optionTotals, chosen);
  const schedule = (p.schedule as unknown as ScheduleRow[]);
  const amounts = allocate(total.priceCents, schedule.map((r) => r.bps));
  const sections = est.sections.filter((s) => !s.optionId || chosen.includes(s.optionId));
  const snapshot: Snapshot = {
    estimateName: est.name,
    sections: sections.map((s) => ({
      name: s.name, scopeNote: s.scopeNote, optionName: s.option?.name ?? null,
      lines: s.lines.map((l) => ({ id: l.id, parentLineId: l.parentLineId, itemId: l.itemId, assemblyId: l.assemblyId, description: l.description, type: l.type, quantity: Number(l.quantity), unit: l.unit, wasteBps: l.wasteBps, unitCostCents: l.unitCostCents, markupBps: l.markupBps })),
    })),
  };
  const clientView = {
    proposal: p.number, company: p.job.org.name, client: p.job.client.name, property: `${p.job.property.street}, ${p.job.property.city}, ${p.job.property.state} ${p.job.property.zip}`,
    job: p.job.name, intro: p.intro, terms: p.terms,
    scope: snapshot.sections.map((s) => ({ name: s.name, option: s.optionName, note: s.scopeNote, price: linesTotals(s.lines).priceCents, items: s.lines.filter((l) => !l.parentLineId).map((l) => `${l.description} — ${+l.quantity.toFixed(2)} ${l.unit}`) })),
    options: est.options.map((o) => ({ id: o.id, name: o.name, kind: o.kind, group: o.groupKey, price: totals.optionTotals.get(o.id)!.priceCents, selected: chosen.includes(o.id) })),
    basePrice: totals.base.priceCents, totalPrice: total.priceCents,
    paymentSchedule: schedule.map((r, i) => ({ name: r.name, pct: r.bps / 100, amount: amounts[i] })),
  };
  const hash = createHash("sha256").update(JSON.stringify(clientView)).digest("hex");
  return { p, est, totals, total, chosen, snapshot, clientView, hash };
}

export function validateSelection(options: { id: string; kind: string; groupKey: string | null }[], selected: string[]) {
  const groups = new Map<string, number>();
  for (const o of options.filter((o) => o.kind === "ALTERNATE" && selected.includes(o.id))) {
    const g = o.groupKey ?? o.id;
    groups.set(g, (groups.get(g) ?? 0) + 1);
  }
  for (const [g, n] of groups) if (n > 1) return `Choose only one option in “${g}”.`;
  return null;
}

export type SignInput = { signerName: string; signerEmail?: string | null; method: "TYPED" | "DRAWN"; typedName?: string | null; imageData?: string | null; consent: boolean; ip?: string | null; userAgent?: string | null; at?: Date };

/** Client signs: locks the baseline, creates the billing schedule, deposit invoice, tasks and commissions; job → WON. */
export async function signProposal(tx: Tx, token: string, selectedOptionIds: string[], s: SignInput) {
  const p = await tx.proposal.findUniqueOrThrow({ where: { token }, include: { job: true } });
  if (!["SENT", "VIEWED"].includes(p.status)) throw new Error(p.status === "ACCEPTED" ? "This proposal is already signed." : "This proposal is no longer open for signature.");
  if (p.validUntil && +p.validUntil < +(s.at ?? new Date())) throw new Error("This proposal has expired. Ask us for an updated one.");
  if (!s.consent) throw new Error("Please agree to sign electronically.");
  if (!s.signerName.trim()) throw new Error("Enter your full name.");
  if (s.method === "TYPED" && !s.typedName?.trim()) throw new Error("Type your name to sign.");
  if (s.method === "DRAWN" && !s.imageData?.startsWith("data:image/png;base64,")) throw new Error("Draw your signature.");
  const doc = await proposalDocument(tx, p.id, selectedOptionIds);
  const err = validateSelection(doc.est.options, doc.chosen);
  if (err) throw new Error(err);
  const at = s.at ?? new Date();
  const sig = await tx.signature.create({ data: { entity: "Proposal", entityId: p.id, signerName: s.signerName.trim(), signerEmail: s.signerEmail ?? null, method: s.method, typedName: s.typedName ?? null, imageData: s.imageData ?? null, consentText: CONSENT_TEXT, ip: s.ip ?? null, userAgent: s.userAgent ?? null, docHash: doc.hash, signedAt: at } });
  await tx.proposal.update({ where: { id: p.id }, data: { status: "ACCEPTED", acceptedAt: at, selectedOptionIds: doc.chosen } });
  const allLines = doc.snapshot.sections.flatMap((x) => x.lines);
  const totals = linesTotals(allLines);
  await tx.contractBaseline.create({
    data: { jobId: p.jobId, proposalId: p.id, estimateId: p.estimateId, selectedOptionIds: doc.chosen, contractValueCents: doc.total.priceCents, costCents: doc.total.costCents, laborHours: new Prisma.Decimal(Math.round(laborHours(allLines) * 100) / 100), snapshot: doc.snapshot as unknown as Prisma.InputJsonValue, docHash: doc.hash },
  });
  if (totals.priceCents !== doc.total.priceCents) throw new Error("Internal: snapshot total mismatch");
  const actor = await systemActor(tx, p.jobId);
  await audit(tx, { orgId: actor.orgId, actorId: null, entity: "Proposal", entityId: p.id, jobId: p.jobId, action: "sign", data: { signer: s.signerName, signatureId: sig.id, hash: doc.hash, total: doc.total.priceCents, options: doc.chosen } });
  if (p.job.stage === "PROPOSAL_SENT") await transitionJobTx(tx, actor, p.jobId, "WON", { reason: `Signed by ${s.signerName}`, at });
  await createBillingItems(tx, p.jobId, p.schedule as unknown as ScheduleRow[]);
  await generateTasksFromBaseline(tx, p.jobId);
  await accrueCommissions(tx, p.jobId, "ON_SIGNING", `signing:${p.jobId}`, doc.total.priceCents, at, doc.total.costCents);
  const { items } = await billingItemAmounts(tx, p.jobId);
  const dep = items.find((i) => i.kind === "DEPOSIT");
  const inv = dep && dep.amount > 0 ? await invoiceBillingItem(tx, actor, dep.id, { send: true, at }) : null;
  return { signature: sig, depositInvoice: inv };
}

/** Deposit paid → job moves from WON to CONTRACTED. Called after any payment. */
export async function afterPayment(tx: Tx, invoiceId: string, at?: Date) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { job: true } });
  if (inv.kind === "DEPOSIT" && inv.status === "PAID" && inv.job.stage === "WON") {
    await transitionJobTx(tx, await systemActor(tx, inv.jobId), inv.jobId, "CONTRACTED", { reason: `Deposit paid (invoice #${inv.number})`, at });
  }
}
