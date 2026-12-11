import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import "@/lib/closeout";
import { recordPayment } from "@/lib/billing";
import { afterPayment } from "@/lib/sell";
import { systemActor } from "@/lib/services";
import { syncPayment, syncSafe } from "@/lib/qbo";

// Stripe webhook: verifies the signature, then records the payment once (idempotent on the session id).
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook not configured", { status: 501 });
  const body = await req.text();
  const sig = req.headers.get("stripe-signature") ?? "";
  const parts = Object.fromEntries(sig.split(",").map((p) => p.split("=") as [string, string]));
  const expected = createHmac("sha256", secret).update(`${parts.t}.${body}`).digest("hex");
  const ok = parts.v1 && parts.v1.length === expected.length && timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
  if (!ok || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return new Response("Bad signature", { status: 400 });
  const evt = JSON.parse(body) as { type: string; data: { object: { id: string; payment_status: string; metadata: Record<string, string> } } };
  if (evt.type === "checkout.session.completed" || evt.type === "checkout.session.async_payment_succeeded") {
    const o = evt.data.object;
    if (o.payment_status !== "paid") return new Response("pending");
    if (await prisma.payment.findFirst({ where: { reference: o.id } })) return new Response("duplicate");
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: o.metadata.invoiceId }, include: { job: true } });
    const pay = await prisma.$transaction(async (tx) => {
      const p = await recordPayment(tx, await systemActor(tx, inv.jobId), inv.id, { amountCents: Number(o.metadata.amountCents), method: o.metadata.method === "ACH" ? "ACH" : "CARD", reference: o.id });
      await afterPayment(tx, inv.id);
      return p;
    });
    await syncSafe(() => syncPayment(prisma, inv.job.orgId, pay.id));
  }
  return new Response("ok");
}
