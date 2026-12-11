import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost } from "@/lib/permissions";
import { STAGES, STAGE_LABEL, STAGE_GROUP, isOpen } from "@/lib/lifecycle";
import { estimateTotals } from "@/lib/estimate-math";
import { fmtMoney, fmtPct } from "@/lib/money";
import { Card, PageHeader, Stat, StageBadge } from "@/components/ui";
import { capacity } from "@/lib/build";
import { jobFinancials } from "@/lib/billing";
import { agingBucket } from "@/lib/billing-math";
import { fmtQty } from "@/lib/money";

export default async function Dashboard() {
  const user = await requireUser();
  if (user.role === "GUEST") redirect("/jobs");
  if (user.role === "CREW") redirect("/crew");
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
  // Owner numbers: contract-based backlog, cash, AR, commissions, warranty, GM by job type
  const sold = jobs.filter((j) => !sellStages.includes(j.stage) && j.stage !== "LOST");
  const fin = showCost ? await Promise.all(sold.map(async (j) => ({ j, f: await jobFinancials(prisma, j.id) }))) : [];
  const openBuild = fin.filter(({ j }) => ["WON", "CONTRACTED", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE"].includes(j.stage));
  const backlogValue = openBuild.reduce((a, { f }) => a + Math.max(0, f.wip.contractCents - f.wip.earnedCents), 0);
  const cap = await capacity(prisma, user.orgId);
  const since = new Date(now - 30 * 86400000);
  const cash30 = showCost ? (await prisma.payment.aggregate({ where: { invoice: { job: { orgId: user.orgId } }, receivedAt: { gte: since } }, _sum: { amountCents: true } }))._sum.amountCents ?? 0 : 0;
  const openInv = showCost ? await prisma.invoice.findMany({ where: { job: { orgId: user.orgId }, status: { in: ["SENT", "PARTIAL"] } }, include: { payments: true } }) : [];
  const ar = openInv.reduce((a, i) => a + i.totalCents - i.payments.reduce((x, p) => x + p.amountCents, 0), 0);
  const arLate = openInv.filter((i) => !["Current", "1–30"].includes(agingBucket(i.dueAt))).reduce((a, i) => a + i.totalCents - i.payments.reduce((x, p) => x + p.amountCents, 0), 0);
  const commOwed = showCost ? (await prisma.commissionAccrual.aggregate({ where: { job: { orgId: user.orgId }, paidAt: null }, _sum: { amountCents: true } }))._sum.amountCents ?? 0 : 0;
  const warranty = fin.reduce((a, { f }) => a + f.warrantyCost, 0);
  const done = fin.filter(({ f }) => f.workComplete);
  const types = [...new Set(done.map(({ j }) => j.jobType))].map((type) => {
    const xs = done.filter(({ j }) => j.jobType === type);
    const rev = xs.reduce((a, { f }) => a + f.wip.contractCents, 0);
    const cost = xs.reduce((a, { f }) => a + f.wip.costToDateCents, 0);
    const est = xs.reduce((a, { f }) => a + f.estimatedCostCents, 0);
    return { type, n: xs.length, rev, gm: rev ? Math.round(((rev - cost) / rev) * 10000) : null, estGm: rev ? Math.round(((rev - est) / rev) * 10000) : null };
  });
  return (
    <div>
      <PageHeader title={`Good day, ${user.name.split(" ")[0]}`} subtitle="Where every job stands right now." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open pipeline" value={fmtMoney(sumP(pipeline), { decimals: false })} sub={`${pipeline.length} jobs in sales stages (priced jobs only)`} />
        <Stat label="Backlog" value={showCost ? fmtMoney(backlogValue, { decimals: false }) : fmtMoney(sumP(backlog), { decimals: false })} sub={`unearned contract · ${cap.crewWeeks == null ? "—" : fmtQty(cap.crewWeeks, 1)} crew-weeks of labor`} />
        <Stat label="Backlog est. margin" value={showCost ? fmtPct(sumP(backlog) ? Math.round(((sumP(backlog) - sumC(backlog)) / sumP(backlog)) * 10000) : null) : "—"} sub="from primary estimates" />
        <Stat label="Win rate (decided)" value={decided.length ? fmtPct(Math.round((won / decided.length) * 10000)) : "—"} sub={`${won} won of ${decided.length}`} />
      </div>
      {showCost && (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Cash collected, 30 days" value={fmtMoney(cash30, { decimals: false })} />
          <Stat label="Receivables" value={<Link href="/invoices" className="hover:underline">{fmtMoney(ar, { decimals: false })}</Link>} sub={`${fmtMoney(arLate, { decimals: false })} over 30 days late`} warn={arLate > 0} />
          <Stat label="Commissions owed" value={<Link href="/commissions" className="hover:underline">{fmtMoney(commOwed, { decimals: false })}</Link>} />
          <Stat label="Warranty cost" value={<Link href="/warranty" className="hover:underline">{fmtMoney(warranty, { decimals: false })}</Link>} sub="after closeout, all jobs" />
        </div>
      )}
      {showCost && types.length > 0 && (
        <Card title="Gross margin by job type (completed jobs, actual vs estimated)" className="mb-6">
          <table className="tbl">
            <thead><tr><th>Job type</th><th className="num">Jobs</th><th className="num">Revenue</th><th className="num">Estimated GM</th><th className="num">Actual GM</th></tr></thead>
            <tbody>{types.map((r) => <tr key={r.type}><td>{r.type}</td><td className="num">{r.n}</td><td className="num">{fmtMoney(r.rev, { decimals: false })}</td><td className="num">{fmtPct(r.estGm)}</td><td className={`num ${r.gm != null && r.estGm != null && r.gm < r.estGm - 300 ? "text-red-700" : ""}`}>{fmtPct(r.gm)}</td></tr>)}</tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500">See the <Link className="underline" href="/reports/wip">WIP report</Link> for jobs in progress.</p>
        </Card>
      )}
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
