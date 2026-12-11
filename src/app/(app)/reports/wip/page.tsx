import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost } from "@/lib/permissions";
import { PageHeader, Card, Stat, StageBadge } from "@/components/ui";
import { fmtMoney, fmtPct } from "@/lib/money";
import { jobFinancials } from "@/lib/billing";

export default async function WipReport({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const user = await requireUser();
  if (!canSeeCost(toActor(user))) redirect("/");
  const { all } = await searchParams;
  const stages = all ? ["WON", "CONTRACTED", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE", "FINAL_INVOICE", "CLOSED", "WARRANTY", "ARCHIVED"] : ["WON", "CONTRACTED", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE", "FINAL_INVOICE"];
  const jobs = await prisma.job.findMany({ where: { orgId: user.orgId, stage: { in: stages as never } }, orderBy: { number: "asc" } });
  const rows = [];
  for (const j of jobs) { const f = await jobFinancials(prisma, j.id); if (f.contract.baseline) rows.push({ j, w: f.wip }); }
  const t = rows.reduce((a, { w }) => ({ c: a.c + w.contractCents, e: a.e + w.estCostCents, ctd: a.ctd + w.costToDateCents, earned: a.earned + w.earnedCents, billed: a.billed + w.billedCents, over: a.over + Math.max(0, w.overUnderCents), under: a.under + Math.max(0, -w.overUnderCents) }), { c: 0, e: 0, ctd: 0, earned: 0, billed: 0, over: 0, under: 0 });
  return (
    <div>
      <PageHeader title="Work in progress" subtitle="Percent complete by cost-to-cost: cost to date ÷ estimated total cost. Earned revenue = % complete × contract. Billed above earned is overbilling (a liability); below is underbilling (an asset)."
        actions={<Link className="btn-ghost" href={all ? "/reports/wip" : "/reports/wip?all=1"}>{all ? "Open jobs only" : "Include closed"}</Link>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Contract value" value={fmtMoney(t.c, { decimals: false })} sub={`${rows.length} jobs`} />
        <Stat label="Earned to date" value={fmtMoney(t.earned, { decimals: false })} />
        <Stat label="Billed to date" value={fmtMoney(t.billed, { decimals: false })} />
        <Stat label="Overbilled" value={fmtMoney(t.over, { decimals: false })} />
        <Stat label="Underbilled" value={fmtMoney(t.under, { decimals: false })} warn={t.under > t.over} />
      </div>
      <Card>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Job</th><th>Stage</th><th className="num">Contract</th><th className="num">Est. cost</th><th className="num">Cost to date</th><th className="num">% complete</th><th className="num">Earned</th><th className="num">Billed</th><th className="num">Over / (under)</th><th className="num">Cost to complete</th><th className="num">Proj. margin</th></tr></thead>
            <tbody>
              {rows.map(({ j, w }) => (
                <tr key={j.id}>
                  <td><Link className="hover:underline" href={`/jobs/${j.id}/money`}>#{j.number} {j.name}</Link></td>
                  <td><StageBadge stage={j.stage} /></td>
                  <td className="num">{fmtMoney(w.contractCents, { decimals: false })}</td>
                  <td className="num">{fmtMoney(w.estCostCents, { decimals: false })}</td>
                  <td className="num">{fmtMoney(w.costToDateCents, { decimals: false })}</td>
                  <td className="num">{fmtPct(w.pctCompleteBps)}</td>
                  <td className="num">{fmtMoney(w.earnedCents, { decimals: false })}</td>
                  <td className="num">{fmtMoney(w.billedCents, { decimals: false })}</td>
                  <td className={`num ${w.overUnderCents < 0 ? "text-red-700" : ""}`}>{w.overUnderCents < 0 ? `(${fmtMoney(-w.overUnderCents, { decimals: false })})` : fmtMoney(w.overUnderCents, { decimals: false })}</td>
                  <td className="num">{fmtMoney(w.costToComplete, { decimals: false })}</td>
                  <td className={`num ${(w.projectedMarginBps ?? 0) < 2500 ? "text-amber-700" : ""}`}>{fmtPct(w.projectedMarginBps)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
