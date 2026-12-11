import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { jobVisibilityWhere } from "@/lib/permissions";
import { PageHeader, Badge } from "@/components/ui";
import { moveDesignTaskAction } from "../../act/sell";

const COLS = ["BRIEF", "CONCEPT", "REVISIONS", "APPROVED"] as const;
const LABEL = { BRIEF: "Brief", CONCEPT: "Concept", REVISIONS: "Revisions", APPROVED: "Approved" };

export default async function DesignBoard() {
  const user = await requireUser();
  const actor = toActor(user);
  const tasks = await prisma.designTask.findMany({
    where: { job: jobVisibilityWhere({ ...actor, orgId: user.orgId }), OR: [{ approvedAt: null }, { approvedAt: { gte: new Date(Date.now() - 45 * 86400000) } }] },
    include: { job: { include: { client: true } }, assignee: true, files: { orderBy: { version: "desc" }, take: 1, include: { clientComments: true } } },
    orderBy: { dueAt: "asc" },
  });
  const now = Date.now();
  return (
    <div>
      <PageHeader title="Design board" subtitle="Design work across all jobs. Approving a design turns its takeoff into the estimate (from the job's Sales & design tab)." />
      <div className="grid gap-3 md:grid-cols-4">
        {COLS.map((c) => (
          <div key={c} className="rounded-lg bg-stone-100 p-2">
            <div className="mb-2 px-1 text-sm font-semibold">{LABEL[c]} <span className="text-xs font-normal text-stone-500">{tasks.filter((t) => t.status === c).length}</span></div>
            <div className="space-y-2">
              {tasks.filter((t) => t.status === c).map((t) => {
                const late = t.dueAt && +t.dueAt < now && c !== "APPROVED";
                const comments = t.files[0]?.clientComments.length ?? 0;
                const i = COLS.indexOf(c);
                return (
                  <div key={t.id} className={`rounded-md border bg-white p-2 text-sm ${late ? "border-red-300" : "border-stone-200"}`}>
                    <Link href={`/jobs/${t.jobId}/sell`} className="font-medium hover:underline">{t.title}</Link>
                    <div className="text-xs text-stone-500">#{t.job.number} {t.job.name} · {t.job.client.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1 text-xs">
                      {t.assignee && <Badge>{t.assignee.name}</Badge>}
                      {t.dueAt && <Badge tone={late ? "red" : "stone"}>due {t.dueAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</Badge>}
                      {t.files[0] && <Badge>v{t.files[0].version}</Badge>}
                      {comments > 0 && <Badge tone="amber">{comments} client comment{comments > 1 ? "s" : ""}</Badge>}
                    </div>
                    {c !== "APPROVED" && (
                      <div className="mt-1 flex gap-2 text-xs">
                        {i > 0 && <form action={moveDesignTaskAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="to" value={COLS[i - 1]} /><button className="underline">← {LABEL[COLS[i - 1]]}</button></form>}
                        {i < 2 && <form action={moveDesignTaskAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="to" value={COLS[i + 1]} /><button className="underline">{LABEL[COLS[i + 1]]} →</button></form>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
