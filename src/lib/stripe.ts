// Stripe Checkout (card + US bank account). Used only when STRIPE_SECRET_KEY is set; otherwise the test simulator runs.
import { prisma } from "./db";
import { feeCents } from "./billing-math";

export const stripeEnabled = () => !!process.env.STRIPE_SECRET_KEY;

export async function createCheckout(inv: { id: string; token: string; number: number; job: { orgId: string; name: string } }, amountCents: number, method: "CARD" | "ACH") {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: inv.job.orgId } });
  const fee = org.passCardFees ? feeCents(amountCents, method, org) : 0;
  const base = process.env.APP_URL ?? "http://localhost:3000";
  const body = new URLSearchParams({
    mode: "payment", "payment_method_types[0]": method === "ACH" ? "us_bank_account" : "card",
    success_url: `${base}/pay/${inv.token}?paid=1`, cancel_url: `${base}/pay/${inv.token}`,
    "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": String(amountCents),
    "line_items[0][price_data][product_data][name]": `Invoice #${inv.number} — ${inv.job.name}`,
    "metadata[invoiceId]": inv.id, "metadata[amountCents]": String(amountCents), "metadata[method]": method, "metadata[feeCents]": String(fee),
  });
  if (fee) { body.set("line_items[1][quantity]", "1"); body.set("line_items[1][price_data][currency]", "usd"); body.set("line_items[1][price_data][unit_amount]", String(fee)); body.set("line_items[1][price_data][product_data][name]", "Processing fee"); }
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" }, body });
  const j = (await res.json()) as { url?: string; error?: { message: string } };
  if (!res.ok || !j.url) throw new Error(`Stripe: ${j.error?.message ?? res.status}`);
  return j.url;
}
