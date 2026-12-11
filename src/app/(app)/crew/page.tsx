import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { Card, Badge, ErrorBanner } from "@/components/ui";
import { clockInAction, clockOutAction, dailyLogAction, setTaskStatusAction } from "../../act/build";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Phone-first view for crew: today's job, clock in/out, tasks, daily log with photos. */
export default async function CrewToday({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const member = await prisma.crewMember.findFirst({ where: { userId: user.id }, include: { crew: true } });
  const today = new Date(iso(new Date()));
  const horizon = new Date(+today + 7 * 86400000);
  const blocks = await prisma.scheduleBlock.findMany({
    where: { job: { orgId: user.orgId }, ...(member ? { crewId: member.crewId } : {}), endDate: { gte: today }, startDate: { lte: horizon } },
    include: { job: { include: { client: true, property: true, tasks: { orderBy: { sort: "asc" } } } }, task: true, crew: true }, orderBy: { startDate: "asc" },
  });
  const open = await prisma.timeEntry.findFirst({ where: { userId: user.id, clockOut: null }, include: { job: true, task: true } });
  const todays = blocks.filter((b) => b.startDate <= today && b.endDate >= today);
  const upcoming = blocks.filter((b) => b.startDate > today);
  const mins = open ? Math.round((Date.now() - +open.clockIn) / 60000) : 0;
  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Today</h1>
        <p className="text-sm text-stone-600">{member ? member.crew.name : "Not on a crew; showing all crews"} · {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>
      </div>
      <ErrorBanner error={error} />
      {open && (
        <div className="rounded-lg border border-moss-600 bg-moss-50 p-4">
          <div className="text-sm">On the clock at <b>#{open.job.number} {open.job.name}</b>{open.task ? ` · ${open.task.title}` : ""}</div>
          <div className="text-2xl font-semibold tabular-nums">{Math.floor(mins / 60)}h {mins % 60}m</div>
          <form action={clockOutAction} className="mt-2"><button className="btn w-full justify-center py-3 text-base">Clock out</button></form>
        </div>
      )}
      {todays.length === 0 && <Card><p className="text-sm text-stone-500">Nothing on your schedule today.</p></Card>}
      {todays.map((b) => (
        <Card key={b.id} title={<span>#{b.job.number} {b.job.name}</span>} actions={<Badge>{b.crew.name}</Badge>}>
          <div className="space-y-3 text-sm">
            <a className="block text-moss-700 underline" href={`https://maps.google.com/?q=${encodeURIComponent(`${b.job.property.street}, ${b.job.property.city} ${b.job.property.state}`)}`}>{b.job.property.street}, {b.job.property.city}</a>
            <div className="text-xs text-stone-500">{b.job.client.name}{b.job.client.phone ? ` · ${b.job.client.phone}` : ""}{b.note ? ` · ${b.note}` : ""}</div>
            {!open && (
              <form action={clockInAction} className="space-y-2">
                <input type="hidden" name="jobId" value={b.jobId} />
                <select className="inp w-full py-2" name="taskId" defaultValue={b.taskId ?? ""}><option value="">General</option>{b.job.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
                <button className="btn w-full justify-center py-3 text-base">Clock in</button>
              </form>
            )}
            <div>
              <div className="mb-1 text-xs font-semibold uppercase text-stone-500">Tasks</div>
              <ul className="space-y-1">
                {b.job.tasks.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2">
                    <span className={t.status === "DONE" ? "text-stone-400 line-through" : ""}>{t.title}</span>
                    {t.status !== "DONE" && <form action={setTaskStatusAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value={t.status === "TODO" ? "IN_PROGRESS" : "DONE"} /><button className="btn-ghost py-1 text-xs">{t.status === "TODO" ? "Start" : "Done"}</button></form>}
                  </li>
                ))}
              </ul>
            </div>
            <form action={dailyLogAction} className="space-y-2 border-t border-stone-100 pt-3" encType="multipart/form-data">
              <input type="hidden" name="jobId" value={b.jobId} />
              <div className="text-xs font-semibold uppercase text-stone-500">Daily log</div>
              <textarea className="inp w-full" name="notes" rows={3} placeholder="What got done today" required />
              <div className="flex gap-2"><input className="inp flex-1" name="weather" placeholder="Weather" /><input className="inp w-20" name="crewSize" placeholder="Crew" inputMode="numeric" /></div>
              <input type="file" name="photos" accept="image/*" capture="environment" multiple className="text-xs" />
              <button className="btn-ghost w-full justify-center py-2">Save log</button>
            </form>
          </div>
        </Card>
      ))}
      {upcoming.length > 0 && (
        <Card title="Coming up">
          <ul className="space-y-1 text-sm">{upcoming.map((b) => <li key={b.id}>{b.startDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}: <Link className="hover:underline" href={`/jobs/${b.jobId}/build`}>#{b.job.number} {b.job.name}</Link></li>)}</ul>
        </Card>
      )}
    </div>
  );
}
