import type { Prisma } from "@prisma/client";
type Tx = Prisma.TransactionClient;
export async function audit(tx: Tx, e: { orgId: string; actorId: string | null; entity: string; entityId: string; jobId?: string | null; action: string; data?: unknown }) {
  await tx.auditLog.create({
    data: { orgId: e.orgId, actorId: e.actorId, entity: e.entity, entityId: e.entityId, jobId: e.jobId ?? null, action: e.action, data: (e.data ?? undefined) as Prisma.InputJsonValue },
  });
}
