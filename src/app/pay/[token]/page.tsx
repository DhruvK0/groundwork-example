import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { invoiceBalance } from "@/lib/billing";
import { feeCents } from "@/lib/billing-math";
import { fmtMoney } from "@/lib/money";
import { PublicShell } from "@/components/PublicShell";
import { ErrorBanner } from "@/components/ui";
import { payInvoiceAction } from "../../act/public";
import { stripeEnabled } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export default async function PayPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string; signed?: string; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const inv = await prisma.invoice.findUnique({ where: { token }, include: { lines: { orderBy: { sort: "asc" } }, job: { include: { org: true, client: true } } } });
  if (!inv || inv.status === "DRAFT" || inv.status === "VOID") notFound();
  const { balance, paid } = await invoiceBalance(prisma, inv.id);
  const org = inv.job.org;
  const live = stripeEnabled();
  return (
    <PublicShell org={org.name}>
      <ErrorBanner error={sp.error} />
      {sp.signed && <div className="mb-4 rounded bg-moss-50 p-3 text-sm text-moss-900">Thank you, your proposal is signed. Pay the deposit below to reserve your spot on the schedule.</div>}
      {sp.paid && <div className="mb-4 rounded bg-moss-50 p-3 text-sm text-moss-900">Payment received. Thank you!</div>}
      <h1 className="text-2xl font-semibold">Invoice #{inv.number}</h1>
      <p className="text-sm text-stone-600">{inv.job.name} · {inv.job.client.name} · issued {inv.issuedAt?.toLocaleDateString()} · due {inv.dueAt?.toLocaleDateString()}</p>
      <div className="mt-4 rounded-lg border border-stone-200 bg-white p-4">
        <table className="tbl"><tbody>
          {inv.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="num">{fmtMoney(l.amountCents)}</td></tr>)}
          {inv.retainageHeldCents > 0 && <tr><td>Retainage held</td><td className="num">−{fmtMoney(inv.retainageHeldCents)}</td></tr>}
          {inv.retainageReleasedCents > 0 && <tr><td>Retainage released</td><td className="num">{fmtMoney(inv.retainageReleasedCents)}</td></tr>}
          <tr><td className="font-semibold">Invoice total</td><td className="num font-semibold">{fmtMoney(inv.totalCents)}</td></tr>
          {paid > 0 && <tr><td>Paid</td><td className="num">−{fmtMoney(paid)}</td></tr>}
          <tr><td className="font-semibold">Balance due</td><td className="num text-lg font-semibold">{fmtMoney(balance)}</td></tr>
        </tbody></table>
      </div>
      {balance > 0 && (
        <form action={payInvoiceAction} className="mt-4 space-y-3 rounded-lg border border-stone-200 bg-white p-4">
          <input type="hidden" name="token" value={token} />
          <div className="text-sm font-medium">Pay online</div>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="method" value="ACH" defaultChecked /> Bank transfer (ACH){org.passCardFees ? ` · fee ${fmtMoney(feeCents(balance, "ACH", org))}` : " · no fee"}</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="method" value="CARD" /> Card{org.passCardFees ? ` · processing fee ${fmtMoney(feeCents(balance, "CARD", org))}` : ""}</label>
          <div><label className="lbl">Amount</label><input className="inp" name="amount" defaultValue={(balance / 100).toFixed(2)} /></div>
          <button className="btn">Pay {fmtMoney(balance)}</button>
          {!live && <p className="text-xs text-amber-700">Test mode: no card is charged. Add STRIPE_SECRET_KEY to take real payments through Stripe Checkout.</p>}
        </form>
      )}
    </PublicShell>
  );
}
