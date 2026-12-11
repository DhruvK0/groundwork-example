import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { STAGE_LABEL, type Stage } from "@/lib/lifecycle";
import { estimateTotals } from "@/lib/estimate-math";
import { fmtMoney } from "@/lib/money";
import { PageHeader, Badge } from "@/components/ui";

const COLS: Stage[] = ["LEAD", "SITE_VISIT", "DESIGN", "ESTIMATE", "PROPOSAL_SENT", "WON"];
const SOURCE: Record<string, string> = { WEB_FORM: "Web form", PHONE: "Phone", REFERRAL: "Referral", REPEAT: "Repeat", HOME_SHOW: "Home show", IMPORT: "Import", OTHER: "Other" };

export default async function Pipeline({ searchParams }: { searchParams: Promise<{ imported?: string; mine?: string }> }) {
  const user = await requireUser();
  if (["GUEST", "CREW"].includes(user.role)) redirect("/jobs");
  const { imported, mine } = await searchParams;
  const jobs = await prisma.job.findMany({
    where: { orgId: user.orgId, stage: { in: COLS }, ...(mine ? { salespersonId: user.id } : {}) },
    include: {
      client: true, salesperson: true, stageEvents: { orderBy: { at: "desc" }, take: 1 },
      followUps: { where: { doneAt: null }, orderBy: { dueAt: "asc" } },
      estimates: { where: { isPrimary: true }, include: { options: true, sections: { include: { lines: true } } } },
      proposals: { where: { status: { in: ["SENT", "VIEWED"] } }, orderBy: { number: "desc" }, take: 1 },
    },
    orderBy: { createdAt: "asc" },
  });
  const now = Date.now();
  const val = (j: (typeof jobs)[number]) => {
    const e = j.estimates[0];
    if (!e) return null;
    return estimateTotals(e.sections.map((s) => ({ id: s.id, optionId: s.optionId, lines: s.lines.map((l) => ({ ...l, quantity: Number(l.quantity) })) })), e.options).base.priceCents;
  };
  const rows = jobs.map((j) => ({ j, value: val(j), age: Math.floor((now - +(j.stageEvents[0]?.at ?? j.createdAt)) / 86400000), overdue: j.followUps.filter((f) => +f.dueAt < now).length, next: j.followUps[0] }));
  return (
    <div>
      <PageHeader title="Pipeline" subtitle="Every open deal by stage. Value is the primary estimate, or the client's budget until there is one."
        actions={<><Link className="btn-ghost" href={mine ? "/pipeline" : "/pipeline?mine=1"}>{mine ? "Everyone" : "Only mine"}</Link><Link className="btn-ghost" href="/pipeline/import">Import CSV</Link><Link className="btn" href="/jobs/new">New lead</Link></>} />
      {imported && <div className="mb-4 rounded-md border border-moss-100 bg-moss-50 px-3 py-2 text-sm text-moss-700">Imported {imported} leads.</div>}
      <div className="grid gap-3 overflow-x-auto" style={{ gridTemplateColumns: `repeat(${COLS.length}, minmax(200px, 1fr))` }}>
        {COLS.map((s) => {
          const xs = rows.filter((r) => r.j.stage === s);
          const total = xs.reduce((a, r) => a + (r.value ?? r.j.budgetHighCents ?? 0), 0);
          return (
            <div key={s} className="rounded-lg bg-stone-100 p-2" data-stage={s}>
              <div className="mb-2 flex items-baseline justify-between px-1">
                <span className="text-sm font-semibold">{STAGE_LABEL[s]}</span>
                <span className="text-xs text-stone-500">{xs.length} · {fmtMoney(total, { decimals: false })}</span>
              </div>
              <div className="space-y-2">
                {xs.map(({ j, value, age, overdue, next }) => (
                  <Link key={j.id} href={`/jobs/${j.id}/sell`} className={`block rounded-md border bg-white p-2 text-sm shadow-sm hover:border-moss-600 ${overdue ? "border-red-300" : "border-stone-200"}`}>
                    <div className="font-medium">#{j.number} {j.name}</div>
                    <div className="text-xs text-stone-500">{j.client.name} · {j.jobType}</div>
                    <div className="mt-1 flex items-center justify-between text-xs">
                      <span className="tabular-nums">{value != null ? fmtMoney(value, { decimals: false }) : j.budgetHighCents ? <span className="text-stone-400">budget {fmtMoney(j.budgetHighCents, { decimals: false })}</span> : "—"}</span>
                      <span className={age > 14 ? "font-medium text-amber-700" : "text-stone-500"}>{age}d in stage</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 text-xs">
                      <Badge>{SOURCE[j.source] ?? j.source}</Badge>
                      {j.salesperson && <Badge>{j.salesperson.name.split(" ")[0]}</Badge>}
                      {overdue > 0 && <Badge tone="red">{overdue} follow-up overdue</Badge>}
                      {!overdue && next && <Badge tone="amber">next {next.dueAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</Badge>}
                      {j.proposals[0] && <Badge tone={j.proposals[0].status === "VIEWED" ? "green" : "stone"}>proposal {j.proposals[0].status.toLowerCase()}</Badge>}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
