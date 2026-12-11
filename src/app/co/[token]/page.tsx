import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { linesTotals, coLineLike, currentContract } from "@/lib/contract";
import { CONSENT_TEXT } from "@/lib/sell";
import { fmtMoney, fmtQty } from "@/lib/money";
import { PublicShell } from "@/components/PublicShell";
import { SignaturePad } from "@/components/SignaturePad";
import { ErrorBanner } from "@/components/ui";
import { approveCoAction, rejectCoAction } from "../../act/public";

export const dynamic = "force-dynamic";

export default async function CoPortal({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ approved?: string; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const co = await prisma.changeOrder.findUnique({ where: { token }, include: { lines: { orderBy: [{ sort: "asc" }, { id: "asc" }] }, job: { include: { org: true, client: true } } } });
  if (!co || co.status === "DRAFT" || co.status === "VOID") notFound();
  const t = linesTotals(co.lines.map(coLineLike));
  const c = await currentContract(prisma, co.jobId);
  const before = co.status === "APPROVED" ? c.valueCents - t.priceCents : c.valueCents;
  const top = co.lines.filter((l) => !l.parentLineId);
  return (
    <PublicShell org={co.job.org.name}>
      <ErrorBanner error={sp.error} />
      {sp.approved && <div className="mb-4 rounded bg-moss-50 p-3 text-sm text-moss-900">Approved. Your contract, schedule and billing have been updated.</div>}
      <h1 className="text-2xl font-semibold">Change order #{co.number}: {co.title}</h1>
      <p className="text-sm text-stone-600">{co.job.name} · {co.job.client.name}</p>
      {co.reason && <p className="mt-3">{co.reason}</p>}
      <div className="mt-4 rounded-lg border border-stone-200 bg-white p-4">
        <ul className="list-disc pl-5 text-sm">{top.map((l) => <li key={l.id}>{l.description} — {fmtQty(Number(l.quantity))} {l.unit}</li>)}</ul>
        <table className="tbl mt-3"><tbody>
          <tr><td>Contract before this change</td><td className="num">{fmtMoney(before)}</td></tr>
          <tr><td className="font-semibold">This change</td><td className="num font-semibold">{t.priceCents >= 0 ? "+" : ""}{fmtMoney(t.priceCents)}</td></tr>
          <tr><td>New contract total</td><td className="num">{fmtMoney(before + t.priceCents)}</td></tr>
          <tr><td>Schedule impact</td><td className="num">{co.scheduleImpactDays ? `${co.scheduleImpactDays} working day(s)` : "none"}</td></tr>
          <tr><td>Billing</td><td className="num">{co.billing === "ON_APPROVAL" ? "Invoiced on approval" : "Added to your next scheduled invoice"}</td></tr>
        </tbody></table>
      </div>
      {co.status === "SENT" ? (
        <>
          <form action={approveCoAction} className="mt-4 space-y-3 rounded-lg border border-stone-200 bg-white p-4">
            <input type="hidden" name="token" value={token} />
            <SignaturePad consentText={CONSENT_TEXT} defaultName={co.job.client.name} defaultEmail={co.job.client.email ?? ""} />
            <button className="btn">Approve change order</button>
          </form>
          <form action={rejectCoAction} className="mt-3 flex gap-2 text-sm"><input type="hidden" name="token" value={token} /><input className="inp flex-1" name="reason" placeholder="Reason (optional)" /><button className="btn-ghost">Decline</button></form>
        </>
      ) : <p className="mt-4 rounded bg-stone-100 p-3 text-sm">Status: <b>{co.status.toLowerCase()}</b>{co.approvedAt ? ` on ${co.approvedAt.toLocaleString()}` : ""}</p>}
    </PublicShell>
  );
}
