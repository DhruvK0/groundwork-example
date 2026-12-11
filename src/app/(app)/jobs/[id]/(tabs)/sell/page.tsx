import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canManageJobs, canEditEstimate, hasJobScope, canSeeCost } from "@/lib/permissions";
import { Card, Badge, Empty, ErrorBanner } from "@/components/ui";
import { AssemblyPicker } from "@/components/AssemblyPicker";
import { fmtMoney, fmtQty } from "@/lib/money";
import { defaultSchedule, type ScheduleRow } from "@/lib/billing";
import { CHECKLIST } from "@/lib/constants";
import { STAGE_LABEL } from "@/lib/lifecycle";
import { loadEstimate } from "@/lib/services";
import type { TakeoffArea } from "@/lib/sell";
import { addFollowUpAction, completeFollowUpAction, saveSiteVisitAction, createDesignTaskAction, moveDesignTaskAction, saveTakeoffAction, approveDesignAction, attachDesignFileAction, createProposalAction, sendProposalAction } from "../../../../../act/sell";

const d = (x: Date | null | undefined) => (x ? x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const dt = (x: Date) => new Date(+x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const STATUS = ["BRIEF", "CONCEPT", "REVISIONS", "APPROVED"] as const;

export default async function SellTab({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id } = await params;
  const { error } = await searchParams;
  const guest = user.role === "GUEST";
  const job = await prisma.job.findFirstOrThrow({
    where: { id, orgId: user.orgId },
    include: {
      client: true, followUps: { orderBy: { dueAt: "asc" }, include: { owner: true } }, siteVisits: { orderBy: { scheduledAt: "desc" }, include: { assignedTo: true } },
      designTasks: { orderBy: { createdAt: "asc" }, include: { assignee: true, files: { orderBy: { version: "desc" }, include: { uploader: true, clientComments: true } } } },
      proposals: { orderBy: { number: "desc" }, include: { estimate: true, baseline: true } }, estimates: { orderBy: { version: "desc" } }, attachments: { where: { designTaskId: null } },
    },
  });
  const manage = canManageJobs(actor) && !guest;
  const team = await prisma.user.findMany({ where: { orgId: user.orgId, role: { in: ["SALES", "OWNER", "DESIGNER"] } } });
  const designers = await prisma.user.findMany({ where: { orgId: user.orgId, role: { in: ["DESIGNER", "GUEST", "OWNER"] }, OR: [{ role: { not: "GUEST" } }, { guestGrants: { some: { jobId: id, revokedAt: null } } }] } });
  const assemblies = await prisma.assembly.findMany({ where: { orgId: user.orgId }, include: { inputs: { orderBy: { sort: "asc" } } }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  const asmProps = assemblies.map((a) => ({ id: a.id, name: a.name, category: a.category, inputs: a.inputs.map((i) => ({ key: i.key, label: i.label, unit: i.unit, defaultValue: Number(i.defaultValue) })) }));
  const asmName = new Map(assemblies.map((a) => [a.id, a]));
  const visit = job.siteVisits[0];
  const sched = defaultSchedule(user.org.depositBps);
  const primary = job.estimates.find((e) => e.isPrimary) ?? job.estimates[0];
  const primaryTotal = primary && canSeeCost(actor) ? (await loadEstimate(prisma, primary.id)).totals.base.priceCents : null;
  const images = job.attachments.filter((a) => a.mime.startsWith("image/"));
  const designImages = job.designTasks.flatMap((t) => t.files).filter((a) => a.mime.startsWith("image/"));

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} />
      {!guest && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Follow-ups">
            <ul className="mb-3 space-y-1 text-sm">
              {job.followUps.map((f) => (
                <li key={f.id} className={`flex items-center justify-between gap-2 ${f.doneAt ? "text-stone-400 line-through" : ""}`}>
                  <span>{f.note} <span className={`text-xs ${!f.doneAt && +f.dueAt < Date.now() ? "font-medium text-red-700" : "text-stone-500"}`}>· {f.owner.name} · due {d(f.dueAt)}</span></span>
                  {!f.doneAt && manage && <form action={completeFollowUpAction}><input type="hidden" name="id" value={f.id} /><button className="text-xs underline">done</button></form>}
                </li>
              ))}
              {job.followUps.length === 0 && <li className="text-stone-500">None.</li>}
            </ul>
            {manage && (
              <form action={addFollowUpAction} className="flex flex-wrap gap-2 text-sm">
                <input type="hidden" name="jobId" value={id} />
                <input className="inp flex-1" name="note" placeholder="Call to review options" required />
                <input className="inp" type="date" name="dueAt" required />
                <select className="inp" name="ownerId" defaultValue={job.salespersonId ?? user.id}>{team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
                <button className="btn-ghost">Add</button>
              </form>
            )}
          </Card>

          <Card title={`Site visit${visit?.completedAt ? " (completed)" : visit ? " (scheduled)" : ""}`}>
            <form action={saveSiteVisitAction} className="space-y-2 text-sm">
              <input type="hidden" name="jobId" value={id} />
              {visit && <input type="hidden" name="id" value={visit.id} />}
              <div className="flex flex-wrap gap-2">
                <input className="inp" type="datetime-local" name="scheduledAt" defaultValue={visit ? dt(visit.scheduledAt) : ""} required />
                <select className="inp" name="assignedToId" defaultValue={visit?.assignedToId ?? job.salespersonId ?? ""}><option value="">Who</option>{team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
                <label className="flex items-center gap-1"><input type="checkbox" name="completed" defaultChecked={!!visit?.completedAt} /> completed</label>
              </div>
              <div className="grid grid-cols-2 gap-1 text-xs">
                {CHECKLIST.map(([k, label]) => <label key={k} className="flex items-center gap-1"><input type="checkbox" name={`c_${k}`} defaultChecked={!!(visit?.checklist as Record<string, boolean> | null)?.[k]} />{label}</label>)}
              </div>
              <div className="text-xs font-semibold text-stone-600">Measurements</div>
              {[0, 1, 2, 3].map((i) => {
                const m = ((visit?.measurements ?? []) as { label: string; value: number; unit: string }[])[i];
                return <div key={i} className="flex gap-1"><input className="inp flex-1" name={`m_label_${i}`} placeholder="Back patio" defaultValue={m?.label} /><input className="inp w-20" name={`m_value_${i}`} placeholder="0" defaultValue={m?.value} /><input className="inp w-16" name={`m_unit_${i}`} placeholder="sqft" defaultValue={m?.unit} /></div>;
              })}
              <textarea className="inp w-full" name="clientWishes" rows={2} placeholder="Client wishes" defaultValue={visit?.clientWishes ?? ""} />
              <input className="inp w-full" name="budgetNotes" placeholder="Budget discussion" defaultValue={visit?.budgetNotes ?? ""} />
              <input className="inp w-full" name="notes" placeholder="Site notes (access, grades, utilities)" defaultValue={visit?.notes ?? ""} />
              {manage && <button className="btn-ghost">{visit ? "Save visit" : "Schedule visit"}</button>}
              <p className="text-xs text-stone-500">Site photos go in Files on the Overview tab.</p>
            </form>
          </Card>
        </div>
      )}

      <Card title="Design" actions={manage && <Link className="text-xs underline" href="/design">design board</Link>}>
        {job.designTasks.length === 0 && <Empty>No design tasks.</Empty>}
        <div className="space-y-4">
          {job.designTasks.map((t) => {
            const takeoff = (t.takeoff ?? []) as TakeoffArea[];
            const canWork = (manage || hasJobScope(actor, id, "UPLOAD_FILES")) && t.status !== "APPROVED";
            return (
              <div key={t.id} className="rounded-md border border-stone-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><span className="font-medium">{t.title}</span> <Badge tone={t.status === "APPROVED" ? "green" : "amber"}>{t.status.toLowerCase()}</Badge> <span className="text-xs text-stone-500">{t.assignee?.name ?? "unassigned"} · due {d(t.dueAt)}</span></div>
                  <div className="flex gap-1">
                    {canWork && STATUS.filter((x) => x !== t.status && x !== "APPROVED").map((x) => <form key={x} action={moveDesignTaskAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="to" value={x} /><button className="btn-ghost text-xs">→ {x.toLowerCase()}</button></form>)}
                    {manage && t.status !== "APPROVED" && <form action={approveDesignAction}><input type="hidden" name="id" value={t.id} /><button className="btn">Approve design{takeoff.length ? " → create estimate" : ""}</button></form>}
                  </div>
                </div>
                {t.brief && <p className="mt-1 text-sm text-stone-600">{t.brief}</p>}
                <div className="mt-2 grid gap-3 lg:grid-cols-2">
                  <div>
                    <div className="lbl">Files (versions)</div>
                    <ul className="text-sm">
                      {t.files.map((a) => <li key={a.id}><a className="underline" href={`/api/files/${a.id}`} target="_blank">v{a.version} {a.filename}</a> <span className="text-xs text-stone-500">{a.uploader.name}</span>{a.clientComments.map((c) => <div key={c.id} className="ml-3 text-xs text-sky-800">💬 {c.authorName}: {c.body}</div>)}</li>)}
                      {t.files.length === 0 && <li className="text-stone-500">No files linked.</li>}
                    </ul>
                    {canWork && job.attachments.length > 0 && (
                      <form action={attachDesignFileAction} className="mt-1 flex gap-1 text-sm">
                        <input type="hidden" name="id" value={t.id} />
                        <select className="inp flex-1" name="attachmentId">{job.attachments.map((a) => <option key={a.id} value={a.id}>{a.filename}</option>)}</select>
                        <button className="btn-ghost">Link as next version</button>
                      </form>
                    )}
                  </div>
                  <div>
                    <div className="lbl">Takeoff (becomes the estimate on approval)</div>
                    <table className="tbl"><tbody>
                      {takeoff.map((a, k) => (
                        <tr key={k}><td>{a.section}</td><td>{asmName.get(a.assemblyId)?.name}</td><td className="text-xs text-stone-600">{Object.entries(a.inputs).map(([key, v]) => `${key} ${fmtQty(v)}`).join(", ")}</td>
                          <td>{canWork && <form action={saveTakeoffAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="delete" value={k} /><button className="btn-danger">×</button></form>}</td></tr>
                      ))}
                      {takeoff.length === 0 && <tr><td className="text-stone-500">No areas yet.</td></tr>}
                    </tbody></table>
                    {canWork && (
                      <div className="mt-2 rounded bg-stone-50 p-2">
                        <TakeoffForm taskId={t.id} assemblies={asmProps} />
                      </div>
                    )}
                    {t.estimateId && <Link className="text-sm underline" href={`/jobs/${id}/estimates/${t.estimateId}`}>Open generated estimate</Link>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {manage && (
          <form action={createDesignTaskAction} className="mt-3 flex flex-wrap gap-2 border-t border-stone-100 pt-3 text-sm">
            <input type="hidden" name="jobId" value={id} />
            <input className="inp" name="title" placeholder="Master plan" required />
            <input className="inp flex-1" name="brief" placeholder="Brief for the designer" />
            <select className="inp" name="assigneeId"><option value="">Assign to…</option>{designers.map((u) => <option key={u.id} value={u.id}>{u.name}{u.role === "GUEST" ? " (freelance)" : ""}</option>)}</select>
            <input className="inp" type="date" name="dueAt" />
            <button className="btn-ghost">Add design task</button>
          </form>
        )}
      </Card>

      {!guest && (
        <Card title="Proposals">
          {job.proposals.length === 0 ? <Empty>No proposal yet.</Empty> : (
            <table className="tbl">
              <thead><tr><th>#</th><th>From</th><th>Status</th><th>Sent</th><th>Viewed</th><th>Signed</th><th className="num">Contract</th><th></th></tr></thead>
              <tbody>
                {job.proposals.map((p) => (
                  <tr key={p.id}>
                    <td>{p.number}</td><td>{p.estimate.name}</td>
                    <td><Badge tone={p.status === "ACCEPTED" ? "green" : p.status === "SUPERSEDED" || p.status === "DECLINED" ? "stone" : "amber"}>{p.status.toLowerCase()}</Badge></td>
                    <td>{d(p.sentAt)}</td><td>{d(p.viewedAt)}</td><td>{d(p.acceptedAt)}</td>
                    <td className="num">{p.baseline ? fmtMoney(p.baseline.contractValueCents) : "—"}</td>
                    <td className="num whitespace-nowrap">
                      <a className="text-xs underline" href={`/p/${p.token}`} target="_blank">client view</a>
                      {p.status === "ACCEPTED" && <> · <a className="text-xs underline" href={`/api/proposals/${p.id}/pdf`} target="_blank">signed PDF</a></>}
                      {p.status === "DRAFT" && canEditEstimate(actor) && <form action={sendProposalAction} className="ml-2 inline"><input type="hidden" name="id" value={p.id} /><button className="btn">Send to client</button></form>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {canEditEstimate(actor) && primary && !job.proposals.some((p) => p.status === "ACCEPTED") && (
            <form action={createProposalAction} className="mt-4 space-y-3 border-t border-stone-100 pt-3 text-sm">
              <div className="flex flex-wrap items-end gap-2">
                <div><label className="lbl">From estimate</label><select className="inp" name="estimateId" defaultValue={primary.id}>{job.estimates.map((e) => <option key={e.id} value={e.id}>{e.name}{e.isPrimary ? " (primary)" : ""}</option>)}</select></div>
                {primaryTotal != null && <span className="text-stone-600">Primary estimate base price {fmtMoney(primaryTotal)}</span>}
              </div>
              <div><label className="lbl">Intro / scope narrative</label><textarea className="inp w-full" rows={2} name="intro" defaultValue={`Thank you for the chance to design and build your ${job.jobType.toLowerCase()} project. Below is the scope we walked through together, with options you can choose before signing.`} /></div>
              <div>
                <label className="lbl">Payment schedule (must total 100%)</label>
                {[...sched, null, null].map((r: ScheduleRow | null, i) => (
                  <div key={i} className="mb-1 flex gap-1">
                    <input className="inp flex-1" name={`sched_name_${i}`} defaultValue={r?.name ?? ""} placeholder="Milestone name" />
                    <select className="inp" name={`sched_kind_${i}`} defaultValue={r?.kind ?? "MILESTONE"}>{["DEPOSIT", "MILESTONE", "PROGRESS", "FINAL"].map((k) => <option key={k}>{k}</option>)}</select>
                    <input className="inp w-16" name={`sched_pct_${i}`} defaultValue={r ? r.bps / 100 : ""} placeholder="%" />
                    <select className="inp" name={`sched_trigger_${i}`} defaultValue={r?.trigger ?? ""}><option value="">bill when…</option>{["WON", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE", "FINAL_INVOICE"].map((k) => <option key={k} value={k}>{STAGE_LABEL[k as keyof typeof STAGE_LABEL]}</option>)}</select>
                  </div>
                ))}
              </div>
              {[...designImages, ...images].length > 0 && (
                <div><label className="lbl">Images to include</label><div className="flex flex-wrap gap-3">{[...designImages, ...images].map((a) => <label key={a.id} className="flex items-center gap-1 text-xs"><input type="checkbox" name="imageIds" value={a.id} defaultChecked={a.kind === "DESIGN"} />{a.filename}</label>)}</div></div>
              )}
              <button className="btn">Create proposal (locks the estimate)</button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}

function TakeoffForm({ taskId, assemblies }: { taskId: string; assemblies: { id: string; name: string; category: string; inputs: { key: string; label: string; unit: string | null; defaultValue: number }[] }[] }) {
  return (
    <div className="space-y-1">
      <AssemblyPicker assemblies={assemblies} sectionId={taskId} action={saveTakeoffAction} hiddenName="id" extra={<input className="inp w-32" name="section" placeholder="Area name" />} />
    </div>
  );
}
