import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Card, Stat, StageBadge, ErrorBanner } from "@/components/ui";
import { ScheduleBoard } from "@/components/ScheduleBoard";
import { capacity } from "@/lib/build";
import { fmtQty } from "@/lib/money";
import { moveBlockAction, scheduleBlockAction } from "../../act/build";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function Schedule({ searchParams }: { searchParams: Promise<{ start?: string; error?: string }> }) {
  const user = await requireUser();
  if (user.role === "GUEST") redirect("/jobs");
  const sp = await searchParams;
  const now = new Date();
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
  const start = sp.start && /^\d{4}-\d{2}-\d{2}$/.test(sp.start) ? sp.start : iso(monday);
  const days = 21;
  const end = iso(new Date(Date.parse(start) + (days - 1) * 86400000));
  const crews = await prisma.crew.findMany({ where: { orgId: user.orgId }, orderBy: { name: "asc" } });
  const blocks = await prisma.scheduleBlock.findMany({ where: { job: { orgId: user.orgId }, endDate: { gte: new Date(start) }, startDate: { lte: new Date(end) } }, include: { job: { include: { client: true } }, task: true } });
  const cap = await capacity(prisma, user.orgId);
  const unscheduled = await prisma.job.findMany({ where: { orgId: user.orgId, stage: { in: ["WON", "CONTRACTED", "SCHEDULED"] }, scheduleBlocks: { none: {} } }, include: { client: true }, orderBy: { number: "asc" } });
  const canEdit = ["OWNER", "PM", "OFFICE"].includes(user.role);
  const shift = (n: number) => iso(new Date(Date.parse(start) + n * 86400000));
  return (
    <div>
      <PageHeader title="Schedule" subtitle={canEdit ? "Drag a job to another crew or day. Length stays the same." : "Crew schedule."}
        actions={<><Link className="btn-ghost" href={`/schedule?start=${shift(-7)}`}>← Week</Link><Link className="btn-ghost" href="/schedule">Today</Link><Link className="btn-ghost" href={`/schedule?start=${shift(7)}`}>Week →</Link></>} />
      <ErrorBanner error={sp.error} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Backlog" value={cap.weeksOfBacklog == null ? "—" : `${fmtQty(cap.weeksOfBacklog, 1)} weeks`} sub={`${fmtQty(cap.remainingHours, 0)} labor hours left on sold work`} />
        <Stat label="Crew-weeks" value={cap.crewWeeks == null ? "—" : fmtQty(cap.crewWeeks, 1)} sub={`${cap.crews} crews, ${cap.weeklyHours} h/week total`} />
        <Stat label="Sold, not scheduled" value={unscheduled.length} warn={unscheduled.length > 0} />
        <Stat label="Blocks in view" value={blocks.length} />
      </div>
      <ScheduleBoard crews={crews.map((c) => ({ id: c.id, name: c.name, color: c.color }))} start={start} days={days} canEdit={canEdit} move={moveBlockAction}
        blocks={blocks.map((b) => ({ id: b.id, jobId: b.jobId, crewId: b.crewId, start: iso(b.startDate), end: iso(b.endDate), label: `#${b.job.number} ${b.job.name}`, sub: b.task?.title ?? b.job.client.name }))} />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Sold, not on the schedule">
          {unscheduled.length === 0 ? <p className="text-sm text-stone-500">Everything sold is scheduled.</p> : (
            <ul className="space-y-2 text-sm">
              {unscheduled.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span><Link href={`/jobs/${j.id}/build`} className="font-medium hover:underline">#{j.number} {j.name}</Link> <StageBadge stage={j.stage} /></span>
                  {canEdit && (
                    <form action={scheduleBlockAction} className="flex gap-1">
                      <input type="hidden" name="jobId" value={j.id} /><input type="hidden" name="back" value="/schedule" />
                      <select className="inp text-xs" name="crewId">{crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                      <input className="inp text-xs" type="date" name="startDate" defaultValue={start} required />
                      <input className="inp text-xs" type="date" name="endDate" />
                      <button className="btn-ghost text-xs">Schedule</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Remaining labor by job">
          <table className="tbl">
            <thead><tr><th>Job</th><th className="num">Est. h</th><th className="num">Done</th><th className="num">Left</th></tr></thead>
            <tbody>{cap.perJob.map((j) => <tr key={j.jobId}><td><Link className="hover:underline" href={`/jobs/${j.jobId}/build`}>#{j.number} {j.name}</Link></td><td className="num">{fmtQty(j.estHours, 0)}</td><td className="num">{fmtQty(j.doneHours, 0)}</td><td className="num">{fmtQty(j.remainingHours, 0)}</td></tr>)}</tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
