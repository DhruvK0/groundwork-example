// Role-based permissions plus per-job guest grants. Pure so it can be unit tested.
export type RoleT = "OWNER" | "SALES" | "DESIGNER" | "ESTIMATOR" | "PM" | "CREW" | "OFFICE" | "GUEST";
export type Scope = "VIEW_SCOPE" | "UPLOAD_FILES" | "COMMENT" | "VIEW_SCHEDULE";
export type Actor = { id: string; role: RoleT; grants: { jobId: string; scopes: Scope[]; revokedAt: Date | null }[] };

const COST_ROLES: RoleT[] = ["OWNER", "SALES", "ESTIMATOR", "PM", "OFFICE"];
export const canSeeCost = (a: Actor) => COST_ROLES.includes(a.role);
export const canEditCatalog = (a: Actor) => ["OWNER", "ESTIMATOR"].includes(a.role);
export const canEditEstimate = (a: Actor) => ["OWNER", "ESTIMATOR", "SALES"].includes(a.role);
export const canManageJobs = (a: Actor) => ["OWNER", "SALES", "ESTIMATOR", "PM", "OFFICE", "DESIGNER"].includes(a.role);
export const canSeeAudit = (a: Actor) => ["OWNER", "OFFICE"].includes(a.role);
export const canManageGuests = (a: Actor) => ["OWNER", "SALES", "PM", "OFFICE"].includes(a.role);
export const isInternal = (a: Actor) => a.role !== "GUEST";

function activeGrant(a: Actor, jobId: string) {
  return a.grants.find((g) => g.jobId === jobId && !g.revokedAt);
}

export function canViewJob(a: Actor, jobId: string) {
  if (a.role === "GUEST") return !!activeGrant(a, jobId);
  return true; // crew sees jobs (scheduling filters come in Phase 4) but never cost
}

export function hasJobScope(a: Actor, jobId: string, scope: Scope) {
  if (a.role !== "GUEST") return scope === "COMMENT" || scope === "UPLOAD_FILES" || scope === "VIEW_SCOPE" || scope === "VIEW_SCHEDULE";
  return !!activeGrant(a, jobId)?.scopes.includes(scope);
}

/** Prisma `where` fragment limiting jobs to what this actor may see. */
export function jobVisibilityWhere(a: Actor & { orgId: string }) {
  if (a.role === "GUEST") return { orgId: a.orgId, guestGrants: { some: { userId: a.id, revokedAt: null } } };
  return { orgId: a.orgId };
}
