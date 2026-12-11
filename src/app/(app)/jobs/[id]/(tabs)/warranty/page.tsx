import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { Card, Badge, Empty, ErrorBanner } from "@/components/ui";
import { fmtMoney } from "@/lib/money";
import { scheduleWarrantyVisitAction, completeWarrantyVisitAction } from "../../../../../act/money";

const d = (x: Date | null | undefined) => (x ? x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");

export default async function WarrantyTab({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const job = await prisma.job.findFirstOrThrow({ where: { id, orgId: user.orgId }, include: { warrantyPeriod: true, warrantyVisits: { orderBy: [{ completedAt: "asc" }, { scheduledAt: "asc" }] }, client: true } });
  const can = ["OWNER", "PM", "OFFICE"].includes(user.role);
  const w = job.warrantyPeriod;
  return (
    <div className="space-y-4">
      <ErrorBanner error={error} />
      <Card title="Warranty period">
        {w ? (
          <p className="text-sm">{w.months}-month workmanship warranty, {d(w.startsAt)} to {d(w.endsAt)}. {+w.endsAt < Date.now() ? <Badge>expired</Badge> : <Badge tone="green">active</Badge>}</p>
        ) : <p className="text-sm text-stone-500">The warranty starts when the job moves to Warranty after closeout. Length comes from the job type (set in Settings).</p>}
        {job.client.portalToken && <p className="mt-2 text-xs text-stone-500">Clients report issues from their <a className="underline" href={`/portal/${job.client.portalToken}`} target="_blank">portal</a>.</p>}
      </Card>
      <Card title="Visits and issues">
        {job.warrantyVisits.length === 0 ? <Empty>No warranty visits.</Empty> : (
          <ul className="space-y-3 text-sm">
            {job.warrantyVisits.map((v) => (
              <li key={v.id} className="rounded border border-stone-100 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{v.kind === "CLIENT_ISSUE" ? "Client issue" : "Scheduled check-in"}{v.issue ? `: ${v.issue}` : ""}</span>
                  {v.completedAt ? <Badge tone="green">done {d(v.completedAt)}</Badge> : <Badge tone="amber">{v.scheduledAt ? `scheduled ${d(v.scheduledAt)}` : "needs scheduling"}</Badge>}
                </div>
                {v.reportedBy && <div className="text-xs text-stone-500">Reported by {v.reportedBy} on {d(v.createdAt)}</div>}
                {v.resolution && <div className="text-xs text-stone-700">Resolution: {v.resolution} · cost {fmtMoney(v.costCents)}</div>}
                {can && !v.completedAt && (
                  <div className="mt-2 flex flex-wrap gap-3">
                    <form action={scheduleWarrantyVisitAction} className="flex gap-1"><input type="hidden" name="id" value={v.id} /><input className="inp text-xs" type="date" name="scheduledAt" required /><button className="btn-ghost text-xs">Schedule</button></form>
                    <form action={completeWarrantyVisitAction} className="flex gap-1"><input type="hidden" name="id" value={v.id} /><input className="inp text-xs" name="resolution" placeholder="What was done" required /><input className="inp w-20 text-xs" name="cost" placeholder="$ cost" /><button className="btn-ghost text-xs">Complete</button></form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {can && w && (
          <form action={scheduleWarrantyVisitAction} className="mt-3 flex flex-wrap gap-2 border-t border-stone-100 pt-3 text-sm">
            <input type="hidden" name="jobId" value={id} />
            <input className="inp flex-1" name="issue" placeholder="Issue (optional)" />
            <input className="inp" type="date" name="scheduledAt" required />
            <button className="btn-ghost">Add visit</button>
          </form>
        )}
      </Card>
    </div>
  );
}
