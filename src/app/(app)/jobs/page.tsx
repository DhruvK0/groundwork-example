import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { jobVisibilityWhere, canManageJobs } from "@/lib/permissions";
import { STAGES, STAGE_LABEL, type Stage } from "@/lib/lifecycle";
import { PageHeader, StageBadge, Card, Empty } from "@/components/ui";
import { fmtMoney } from "@/lib/money";

export default async function Jobs({ searchParams }: { searchParams: Promise<{ stage?: string; q?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { stage, q } = await searchParams;
  const jobs = await prisma.job.findMany({
    where: {
      ...jobVisibilityWhere(actor),
      ...(stage && STAGES.includes(stage as Stage) ? { stage: stage as Stage } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { client: { name: { contains: q, mode: "insensitive" as const } } }] } : {}),
    },
    include: { client: true, property: true, salesperson: true },
    orderBy: { number: "desc" },
  });
  const guest = user.role === "GUEST";
  return (
    <div>
      <PageHeader title={guest ? "Jobs shared with you" : "Jobs"} subtitle={guest ? "You can only see jobs you were invited to." : "One record per job, from first call to warranty."}
        actions={canManageJobs(actor) && <Link className="btn" href="/jobs/new">New lead</Link>} />
      {!guest && (
        <form className="mb-4 flex flex-wrap gap-2">
          <input className="inp" name="q" placeholder="Search job or client" defaultValue={q} />
          <select className="inp" name="stage" defaultValue={stage ?? ""}>
            <option value="">All stages</option>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select>
          <button className="btn-ghost">Filter</button>
        </form>
      )}
      <Card>
        {jobs.length === 0 ? <Empty>No jobs match.</Empty> : (
          <table className="tbl">
            <thead><tr><th>#</th><th>Job</th><th>Client / property</th><th>Type</th><th>Stage</th>{!guest && <th>Sales</th>}{!guest && <th className="num">Budget</th>}</tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="text-stone-500">{j.number}</td>
                  <td><Link className="font-medium hover:underline" href={`/jobs/${j.id}`}>{j.name}</Link></td>
                  <td>{j.client.name}<div className="text-xs text-stone-500">{j.property.street}, {j.property.city}</div></td>
                  <td>{j.jobType}</td>
                  <td><StageBadge stage={j.stage} /></td>
                  {!guest && <td>{j.salesperson?.name ?? "—"}</td>}
                  {!guest && <td className="num">{j.budgetLowCents != null ? `${fmtMoney(j.budgetLowCents, { decimals: false })}–${fmtMoney(j.budgetHighCents, { decimals: false })}` : "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
