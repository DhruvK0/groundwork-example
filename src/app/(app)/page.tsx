import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost } from "@/lib/permissions";
import { STAGES, STAGE_LABEL, STAGE_GROUP, isOpen } from "@/lib/lifecycle";
import { estimateTotals } from "@/lib/estimate-math";
import { fmtMoney, fmtPct } from "@/lib/money";
import { Card, PageHeader, Stat, StageBadge } from "@/components/ui";

export default async function Dashboard() {
  const user = await requireUser();
  if (user.role === "GUEST") redirect("/jobs");
  const showCost = canSeeCost(toActor(user));
  const jobs = await prisma.job.findMany({
    where: { orgId: user.orgId },
    include: { client: true, estimates: { where: { isPrimary: true }, include: { options: true, sections: { include: { lines: true } } } } },
    orderBy: { updatedAt: "desc" },
  });
  const valueOf = (j: (typeof jobs)[number]) => {
    const e = j.estimates[0];
    if (!e) return null;
    const t = estimateTotals(e.sections.map((s) => ({ id: s.id, optionId: s.optionId, lines: s.lines.map((l) => ({ ...l, quantity: Number(l.quantity) })) })), e.options);
    return t.base;
  };
  const withVal = jobs.map((j) => ({ j, t: valueOf(j) }));
  const sellStages = ["LEAD", "SITE_VISIT", "DESIGN", "ESTIMATE", "PROPOSAL_SENT"];
  const pipeline = withVal.filter((x) => sellStages.includes(x.j.stage));
  const backlog = withVal.filter((x) => ["WON", "CONTRACTED", "SCHEDULED", "IN_PROGRESS"].includes(x.j.stage));
  const sumP = (xs: typeof withVal) => xs.reduce((a, x) => a + (x.t?.priceCents ?? 0), 0);
  const sumC = (xs: typeof withVal) => xs.reduce((a, x) => a + (x.t?.costCents ?? 0), 0);
  const decided = jobs.filter((j) => !sellStages.includes(j.stage));
  const won = decided.filter((j) => j.stage !== "LOST").length;
  const now = Date.now();
  return (
    <div>
      <PageHeader title={`Good day, ${user.name.split(" ")[0]}`} subtitle="Where every job stands right now." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open pipeline" value={fmtMoney(sumP(pipeline), { decimals: false })} sub={`${pipeline.length} jobs in sales stages (priced jobs only)`} />
        <Stat label="Backlog" value={fmtMoney(sumP(backlog), { decimals: false })} sub={`${backlog.length} sold, not finished`} />
        <Stat label="Backlog est. margin" value={showCost ? fmtPct(sumP(backlog) ? Math.round(((sumP(backlog) - sumC(backlog)) / sumP(backlog)) * 10000) : null) : "—"} sub="From estimates; actuals arrive in Phase 6" />
        <Stat label="Win rate (decided)" value={decided.length ? fmtPct(Math.round((won / decided.length) * 10000)) : "—"} sub={`${won} won of ${decided.length}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Jobs by stage" className="lg:col-span-1">
          <table className="tbl">
            <tbody>
              {STAGES.map((s) => {
                const xs = withVal.filter((x) => x.j.stage === s);
                return (
                  <tr key={s}>
                    <td><Link className="hover:underline" href={`/jobs?stage=${s}`}>{STAGE_LABEL[s]}</Link> <span className="text-xs text-stone-400">{STAGE_GROUP[s]}</span></td>
                    <td className="num">{xs.length}</td>
                    <td className="num text-stone-500">{fmtMoney(sumP(xs), { decimals: false })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <Card title="Pipeline needing attention" className="lg:col-span-2">
          <table className="tbl">
            <thead><tr><th>Job</th><th>Stage</th><th className="num">Age</th><th className="num">Value</th></tr></thead>
            <tbody>
              {pipeline.filter((x) => isOpen(x.j.stage)).sort((a, b) => +a.j.createdAt - +b.j.createdAt).map(({ j, t }) => (
                <tr key={j.id}>
                  <td><Link href={`/jobs/${j.id}`} className="font-medium hover:underline">#{j.number} {j.name}</Link><div className="text-xs text-stone-500">{j.client.name}</div></td>
                  <td><StageBadge stage={j.stage} /></td>
                  <td className="num">{Math.round((now - +j.createdAt) / 86400000)}d</td>
                  <td className="num">{t ? fmtMoney(t.priceCents, { decimals: false }) : <span className="text-stone-400">budget {fmtMoney(j.budgetHighCents, { decimals: false })}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
