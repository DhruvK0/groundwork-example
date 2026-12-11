"use server";
// Client-facing actions. No login: access is by unguessable token in the link.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import "@/lib/closeout";
import { reportIssue } from "@/lib/closeout";
import { s, fail } from "./util";
import { signProposal, afterPayment, type SignInput } from "@/lib/sell";
import { approveChangeOrder, rejectChangeOrder } from "@/lib/changeorders";
import { recordPayment, invoiceBalance } from "@/lib/billing";
import { syncPayment, syncInvoice, syncSafe } from "@/lib/qbo";
import { createJob, systemActor } from "@/lib/services";
import { toCents } from "@/lib/money";
import { stripeEnabled, createCheckout } from "@/lib/stripe";

async function signer(f: FormData): Promise<SignInput> {
  const h = await headers();
  return {
    signerName: s(f, "signerName"), signerEmail: s(f, "signerEmail") || null, method: s(f, "method") === "DRAWN" ? "DRAWN" : "TYPED",
    typedName: s(f, "typedName") || null, imageData: s(f, "imageData") || null, consent: f.get("consent") === "on",
    ip: h.get("x-forwarded-for")?.split(",")[0] ?? null, userAgent: h.get("user-agent"),
  };
}

export async function markProposalViewed(token: string) {
  await prisma.proposal.updateMany({ where: { token, status: "SENT" }, data: { status: "VIEWED", viewedAt: new Date() } });
}

export async function signProposalAction(f: FormData) {
  const token = s(f, "token");
  const sel = f.getAll("opt").map(String).concat(f.getAll("alt").map(String)).filter((x) => x && x !== "none");
  const back = `/p/${token}?${sel.map((o) => `opt=${o}`).join("&")}`;
  let invToken: string | null = null;
  try {
    const sig = await signer(f);
    const r = await prisma.$transaction((tx) => signProposal(tx, token, sel, sig), { timeout: 30000 });
    invToken = r.depositInvoice?.token ?? null;
    if (r.depositInvoice) { const orgId = (await prisma.job.findUniqueOrThrow({ where: { id: r.depositInvoice.jobId } })).orgId; await syncSafe(() => syncInvoice(prisma, orgId, r.depositInvoice!.id)); }
  } catch (e) { fail(back, (e as Error).message); }
  redirect(invToken ? `/pay/${invToken}?signed=1` : `/p/${token}`);
}

export async function payInvoiceAction(f: FormData) {
  const token = s(f, "token");
  const method = s(f, "method") === "ACH" ? "ACH" : "CARD";
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { token }, include: { job: true } });
  const { balance } = await invoiceBalance(prisma, inv.id);
  if (balance <= 0) fail(`/pay/${token}`, "This invoice is already paid.");
  const amount = s(f, "amount") ? Math.min(balance, toCents(s(f, "amount"))) : balance;
  if (stripeEnabled()) {
    const url = await createCheckout(inv, amount, method);
    redirect(url);
  }
  // Test-mode simulator: records the payment exactly as a successful Stripe webhook would.
  try {
    const actor = await systemActor(prisma, inv.jobId);
    const pay = await prisma.$transaction(async (tx) => {
      const p = await recordPayment(tx, actor, inv.id, { amountCents: amount, method, reference: `TEST-${Date.now()}`, testMode: true });
      await afterPayment(tx, inv.id);
      return p;
    }, { timeout: 30000 });
    await syncSafe(() => syncPayment(prisma, inv.job.orgId, pay.id));
  } catch (e) { fail(`/pay/${token}`, (e as Error).message); }
  redirect(`/pay/${token}?paid=1`);
}

export async function approveCoAction(f: FormData) {
  const token = s(f, "token");
  const co = await prisma.changeOrder.findUniqueOrThrow({ where: { token } });
  try {
    const sig = await signer(f);
    const r = await prisma.$transaction((tx) => approveChangeOrder(tx, co.id, { signature: sig }), { timeout: 30000 });
    if (r.invoiceId) { const j = await prisma.job.findUniqueOrThrow({ where: { id: co.jobId } }); await syncSafe(() => syncInvoice(prisma, j.orgId, r.invoiceId!)); }
  } catch (e) { fail(`/co/${token}`, (e as Error).message); }
  redirect(`/co/${token}?approved=1`);
}

export async function rejectCoAction(f: FormData) {
  const token = s(f, "token");
  const co = await prisma.changeOrder.findUniqueOrThrow({ where: { token } });
  try { await prisma.$transaction((tx) => rejectChangeOrder(tx, co.id, s(f, "reason") || null)); } catch (e) { fail(`/co/${token}`, (e as Error).message); }
  redirect(`/co/${token}`);
}

export async function clientCommentAction(f: FormData) {
  const token = s(f, "portal");
  const client = await prisma.client.findUniqueOrThrow({ where: { portalToken: token } });
  const att = await prisma.attachment.findFirstOrThrow({ where: { id: s(f, "attachmentId"), job: { clientId: client.id } } });
  if (!s(f, "body")) return;
  await prisma.clientComment.create({ data: { attachmentId: att.id, entity: "DesignFile", entityId: att.id, authorName: client.name, body: s(f, "body") } });
  revalidatePath(`/portal/${token}`);
}

export async function reportIssueAction(f: FormData) {
  const token = s(f, "portal");
  const client = await prisma.client.findUniqueOrThrow({ where: { portalToken: token } });
  const job = await prisma.job.findFirstOrThrow({ where: { id: s(f, "jobId"), clientId: client.id } });
  if (!s(f, "issue")) fail(`/portal/${token}`, "Describe the issue.");
  await prisma.$transaction((tx) => reportIssue(tx, job.id, s(f, "issue"), client.name));
  redirect(`/portal/${token}?reported=1`);
}

/** Public web lead form: client + property + job in one step. */
export async function webLeadAction(f: FormData) {
  const slug = s(f, "slug");
  const org = await prisma.organization.findUniqueOrThrow({ where: { slug } });
  if (s(f, "website")) redirect(`/f/${slug}?thanks=1`); // honeypot
  if (!s(f, "name") || !s(f, "street") || (!s(f, "email") && !s(f, "phone"))) fail(`/f/${slug}`, "Please add your name, address and an email or phone.");
  const owner = await prisma.user.findFirstOrThrow({ where: { orgId: org.id, role: "OWNER" } });
  const client = await prisma.client.create({ data: { orgId: org.id, name: s(f, "name"), email: s(f, "email") || null, phone: s(f, "phone") || null } });
  const prop = await prisma.property.create({ data: { clientId: client.id, street: s(f, "street"), city: s(f, "city"), state: s(f, "state") || "MN", zip: s(f, "zip"), label: "Home" } });
  const [lo, hi] = (s(f, "budget") || "").split("-").map((x) => (x ? Number(x) * 100 : null));
  const job = await createJob(prisma, { id: owner.id, orgId: org.id }, { name: s(f, "project") || "New project", jobType: s(f, "type") || "Other", clientId: client.id, propertyId: prop.id, source: "WEB_FORM", description: s(f, "notes") || null, budgetLowCents: lo ?? null, budgetHighCents: hi ?? null, desiredTiming: s(f, "timing") || null });
  await prisma.followUp.create({ data: { jobId: job.id, ownerId: owner.id, dueAt: new Date(Date.now() + 86400000), note: "New web lead: call within 24h to qualify" } });
  redirect(`/f/${slug}?thanks=1`);
}
