import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Card, Stat, Badge, Empty } from "@/components/ui";
import { fmtMoney } from "@/lib/money";

export default async function WarrantyQueue() {
  const user = await requireUser();
  if (["GUEST", "CREW"].includes(user.role)) redirect("/");
  const open = await prisma.warrantyVisit.findMany({ where: { job: { orgId: user.orgId }, completedAt: null }, include: { job: { include: { client: true } } }, orderBy: [{ scheduledAt: "asc" }] });
  const periods = await prisma.warrantyPeriod.findMany({ where: { job: { orgId: user.orgId }, endsAt: { gte: new Date() } }, include: { job: true } });
  const cost = await prisma.costEntry.aggregate({ where: { job: { orgId: user.orgId }, type: "WARRANTY" }, _sum: { amountCents: true } });
  const now = Date.now();
  return (
    <div>
      <PageHeader title="Warranty" subtitle="Open check-ins and client-reported issues across all jobs." />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Jobs under warranty" value={periods.length} />
        <Stat label="Open visits" value={open.length} sub={`${open.filter((v) => v.kind === "CLIENT_ISSUE").length} client issues`} />
        <Stat label="Warranty cost to date" value={fmtMoney(cost._sum.amountCents ?? 0)} />
      </div>
      <Card>
        {open.length === 0 ? <Empty>Nothing open.</Empty> : (
          <table className="tbl">
            <thead><tr><th>Job</th><th>Client</th><th>Kind</th><th>Issue</th><th>Scheduled</th></tr></thead>
            <tbody>
              {open.map((v) => (
                <tr key={v.id}>
                  <td><Link className="hover:underline" href={`/jobs/${v.jobId}/warranty`}>#{v.job.number} {v.job.name}</Link></td>
                  <td>{v.job.client.name}</td>
                  <td>{v.kind === "CLIENT_ISSUE" ? <Badge tone="red">client issue</Badge> : <Badge>check-in</Badge>}</td>
                  <td>{v.issue ?? "—"}</td>
                  <td>{v.scheduledAt ? <span className={+v.scheduledAt < now ? "font-medium text-red-700" : ""}>{v.scheduledAt.toLocaleDateString()}</span> : <Badge tone="amber">not scheduled</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
