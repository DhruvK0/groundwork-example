import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { getCurrentUser, toActor } from "@/lib/session";
import { canViewJob } from "@/lib/permissions";
import { UPLOAD_DIR } from "@/lib/uploads";

// Staff and guests: by session + job permission. Clients: by proposal or portal token (?t=), limited to files shared with them.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = new URL(req.url).searchParams.get("t");
  const a = await prisma.attachment.findUnique({ where: { id }, include: { job: true } });
  if (!a) return new Response("Not found", { status: 404 });
  let ok = false;
  if (t) {
    const prop = await prisma.proposal.findUnique({ where: { token: t } });
    if (prop && prop.jobId === a.jobId && prop.imageIds.includes(a.id)) ok = true;
    const client = await prisma.client.findUnique({ where: { portalToken: t } });
    if (client && client.id === a.job.clientId && (a.kind === "DESIGN" || a.dailyLogId)) ok = true;
  } else {
    const user = await getCurrentUser();
    if (user && user.orgId === a.job.orgId && canViewJob(toActor(user), a.jobId)) ok = true;
  }
  if (!ok) return new Response("Not found", { status: 404 });
  const buf = await readFile(path.join(UPLOAD_DIR, path.basename(a.storageKey))).catch(() => null);
  if (!buf) return new Response("File missing", { status: 404 });
  const inline = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"].includes(a.mime);
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": a.mime, "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${a.filename.replace(/["\r\n]/g, "")}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
}
