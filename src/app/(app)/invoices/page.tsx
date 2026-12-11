import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Card, Stat, Badge, Empty } from "@/components/ui";
import { fmtMoney } from "@/lib/money";
import { agingBucket, AGING_BUCKETS } from "@/lib/billing-math";
import { remindAction } from "../../act/money";

export default async function Receivables() {
  const user = await requireUser();
  if (!["OWNER", "OFFICE", "SALES", "PM", "ESTIMATOR"].includes(user.role)) redirect("/");
  const invs = await prisma.invoice.findMany({ where: { job: { orgId: user.orgId }, status: { in: ["SENT", "PARTIAL"] } }, include: { job: { include: { client: true } }, payments: true }, orderBy: { dueAt: "asc" } });
  const rows = invs.map((i) => ({ i, bal: i.totalCents - i.payments.reduce((a, p) => a + p.amountCents, 0), bucket: agingBucket(i.dueAt) }));
  const by = Object.fromEntries(AGING_BUCKETS.map((b) => [b, rows.filter((r) => r.bucket === b).reduce((a, r) => a + r.bal, 0)]));
  const total = rows.reduce((a, r) => a + r.bal, 0);
  const since = new Date(Date.now() - 30 * 86400000);
  const collected30 = await prisma.payment.aggregate({ where: { invoice: { job: { orgId: user.orgId } }, receivedAt: { gte: since } }, _sum: { amountCents: true } });
  const office = ["OWNER", "OFFICE"].includes(user.role);
  return (
    <div>
      <PageHeader title="Receivables" subtitle="Open invoices by age. Reminders go to the client with their pay link." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Total AR" value={fmtMoney(total, { decimals: false })} sub={`${rows.length} open invoices`} />
        {AGING_BUCKETS.map((b) => <Stat key={b} label={b === "Current" ? "Current" : `${b} days`} value={fmtMoney(by[b], { decimals: false })} warn={b !== "Current" && b !== "1–30" && by[b] > 0} />)}
        <Stat label="Collected, 30 days" value={fmtMoney(collected30._sum.amountCents ?? 0, { decimals: false })} />
      </div>
      <Card title="Open invoices">
        {rows.length === 0 ? <Empty>Nothing outstanding.</Empty> : (
          <form action={remindAction}>
            <table className="tbl">
              <thead><tr>{office && <th />}<th>Invoice</th><th>Job</th><th>Client</th><th>Due</th><th>Age</th><th className="num">Total</th><th className="num">Balance</th><th>Reminders</th></tr></thead>
              <tbody>
                {rows.map(({ i, bal, bucket }) => (
                  <tr key={i.id}>
                    {office && <td><input type="checkbox" name="id" value={i.id} defaultChecked={bucket !== "Current"} /></td>}
                    <td>#{i.number} <Badge tone={i.status === "PARTIAL" ? "amber" : "stone"}>{i.status}</Badge></td>
                    <td><Link className="hover:underline" href={`/jobs/${i.jobId}/money`}>#{i.job.number} {i.job.name}</Link></td>
                    <td>{i.job.client.name}</td>
                    <td>{i.dueAt?.toLocaleDateString("en-US", { month: "short", day: "numeric" }) ?? "—"}</td>
                    <td><Badge tone={bucket === "Current" ? "green" : bucket === "1–30" ? "amber" : "red"}>{bucket}</Badge></td>
                    <td className="num">{fmtMoney(i.totalCents)}</td>
                    <td className="num font-medium">{fmtMoney(bal)}</td>
                    <td className="text-xs text-stone-500">{i.reminders ? `${i.reminders}, last ${i.lastReminderAt?.toLocaleDateString()}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {office && <button className="btn mt-3">Send reminders to selected</button>}
          </form>
        )}
      </Card>
    </div>
  );
}
