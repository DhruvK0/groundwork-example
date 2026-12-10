import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { getCurrentUser, toActor } from "@/lib/session";
import { canViewJob } from "@/lib/permissions";
import { UPLOAD_DIR } from "@/lib/uploads";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in", { status: 401 });
  const { id } = await params;
  const a = await prisma.attachment.findFirst({ where: { id, job: { orgId: user.orgId } } });
  if (!a || !canViewJob(toActor(user), a.jobId)) return new Response("Not found", { status: 404 });
  const buf = await readFile(path.join(UPLOAD_DIR, path.basename(a.storageKey))).catch(() => null);
  if (!buf) return new Response("File missing", { status: 404 });
  const inline = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"].includes(a.mime);
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": a.mime, "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${a.filename.replace(/"/g, "")}"`, "X-Content-Type-Options": "nosniff" } });
}
