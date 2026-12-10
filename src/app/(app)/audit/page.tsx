import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeAudit } from "@/lib/permissions";
import { Card, PageHeader } from "@/components/ui";

export default async function Audit({ searchParams }: { searchParams: Promise<{ entity?: string }> }) {
  const user = await requireUser();
  if (!canSeeAudit(toActor(user))) redirect("/");
  const { entity } = await searchParams;
  const rows = await prisma.auditLog.findMany({ where: { orgId: user.orgId, ...(entity ? { entity } : {}) }, include: { actor: true }, orderBy: { at: "desc" }, take: 300 });
  const entities = (await prisma.auditLog.groupBy({ by: ["entity"], where: { orgId: user.orgId } })).map((e) => e.entity);
  return (
    <div>
      <PageHeader title="Audit log" subtitle="Append-only record of every scope, price and stage change." />
      <form className="mb-3 flex gap-2"><select className="inp" name="entity" defaultValue={entity ?? ""}><option value="">All</option>{entities.map((e) => <option key={e}>{e}</option>)}</select><button className="btn-ghost">Filter</button></form>
      <Card>
        <table className="tbl">
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Job</th><th>Detail</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-stone-500">{r.at.toLocaleString()}</td>
                <td>{r.actor?.name ?? "system"}</td>
                <td><b>{r.entity}</b> {r.action}</td>
                <td>{r.jobId && <Link className="underline" href={`/jobs/${r.jobId}`}>open</Link>}</td>
                <td className="max-w-md truncate font-mono text-xs text-stone-500" title={JSON.stringify(r.data)}>{r.data ? JSON.stringify(r.data) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
