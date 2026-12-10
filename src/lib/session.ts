import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "./db";
import type { Actor } from "./permissions";

// DEMO AUTH: a cookie holding the user id, set by the "sign in as" page.
// Swap for real auth (magic link/SSO) behind this function.
export async function getCurrentUser() {
  const id = (await cookies()).get("gw_user")?.value;
  if (!id) return null;
  const u = await prisma.user.findUnique({ where: { id }, include: { guestGrants: true, org: true } });
  if (!u || !u.active) return null;
  return u;
}

export async function requireUser() {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

export function toActor(u: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>): Actor & { orgId: string } {
  return { id: u.id, role: u.role, orgId: u.orgId, grants: u.guestGrants.map((g) => ({ jobId: g.jobId, scopes: g.scopes, revokedAt: g.revokedAt })) };
}
