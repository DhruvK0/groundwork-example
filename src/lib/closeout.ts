// Warranty: starts when a closed job enters WARRANTY; visits scheduled; issues and costs tracked.
import { Prisma } from "@prisma/client";
import { onStageChange } from "./services";
import { audit } from "./audit";

type Tx = Prisma.TransactionClient;
export const DEFAULT_WARRANTY_MONTHS: Record<string, number> = { Patio: 24, "Retaining wall": 24, Driveway: 24, "Outdoor kitchen": 12, Planting: 12, "Full yard": 12, Irrigation: 12, Lighting: 12 };
const addMonths = (d: Date, m: number) => { const x = new Date(d); x.setMonth(x.getMonth() + m); return x; };

export async function startWarranty(tx: Tx, jobId: string, at: Date) {
  const job = await tx.job.findUniqueOrThrow({ where: { id: jobId }, include: { org: true } });
  const table = { ...DEFAULT_WARRANTY_MONTHS, ...((job.org.warrantyMonths ?? {}) as Record<string, number>) };
  const months = table[job.jobType] ?? 12;
  const existing = await tx.warrantyPeriod.findUnique({ where: { jobId } });
  if (existing) return existing;
  const w = await tx.warrantyPeriod.create({ data: { jobId, startsAt: at, endsAt: addMonths(at, months), months } });
  for (const m of [6, 12].filter((m) => m <= months)) await tx.warrantyVisit.create({ data: { jobId, kind: "SCHEDULED", scheduledAt: addMonths(at, m) } });
  return w;
}

export async function reportIssue(tx: Tx, jobId: string, issue: string, reportedBy: string) {
  const w = await tx.warrantyPeriod.findUnique({ where: { jobId } });
  const v = await tx.warrantyVisit.create({ data: { jobId, kind: "CLIENT_ISSUE", issue, reportedBy, scheduledAt: null } });
  const job = await tx.job.findUniqueOrThrow({ where: { id: jobId }, include: { client: true } });
  await tx.outboxMessage.create({ data: { orgId: job.orgId, jobId, to: "office", subject: `Warranty issue reported on #${job.number} ${job.name}${w && +w.endsAt < Date.now() ? " (OUT OF WARRANTY)" : ""}`, body: `${reportedBy}: ${issue}` } });
  await audit(tx, { orgId: job.orgId, actorId: null, entity: "WarrantyVisit", entityId: v.id, jobId, action: "client_issue", data: { issue } });
  return v;
}

export async function completeWarrantyVisit(tx: Tx, actor: { id: string; orgId: string }, visitId: string, resolution: string, costCents: number, at?: Date) {
  const v = await tx.warrantyVisit.findUniqueOrThrow({ where: { id: visitId } });
  const when = at ?? new Date();
  await tx.warrantyVisit.update({ where: { id: visitId }, data: { completedAt: when, resolution, costCents } });
  if (costCents > 0) await tx.costEntry.create({ data: { jobId: v.jobId, type: "WARRANTY", amountCents: costCents, date: when, description: `Warranty: ${v.issue ?? "scheduled visit"}`, warrantyVisitId: v.id } });
  await audit(tx, { orgId: actor.orgId, actorId: actor.id, entity: "WarrantyVisit", entityId: visitId, jobId: v.jobId, action: "complete", data: { costCents } });
}

onStageChange(async (tx, job, _from, to, at) => {
  if (to === "WARRANTY") await startWarranty(tx, job.id, at);
});
