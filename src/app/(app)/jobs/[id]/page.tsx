import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost, canViewJob, hasJobScope, canManageJobs, canManageGuests, canEditEstimate, canSeeAudit } from "@/lib/permissions";
import { TRANSITIONS, STAGE_LABEL, LOST_REASONS, isBackward, type Stage } from "@/lib/lifecycle";
import { estimateTotals } from "@/lib/estimate-math";
import { fmtMoney, fmtPct } from "@/lib/money";
import { Card, PageHeader, StageBadge, Badge, Empty, ErrorBanner } from "@/components/ui";
import { transitionAction, uploadAttachmentAction, addCommentAction, grantGuestAction, revokeGuestAction, createEstimateAction, updateJobTeamAction, setPrimaryEstimateAction } from "../../../actions";

const fmtDate = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const fmtSize = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`);

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id } = await params;
  const { error } = await searchParams;
  const job = await prisma.job.findFirst({
    where: { id, orgId: user.orgId },
    include: {
      client: true, property: true, salesperson: true, designer: true,
      stageEvents: { orderBy: { at: "desc" }, include: { actor: true } },
      attachments: { orderBy: { createdAt: "desc" }, include: { uploader: true } },
      comments: { orderBy: { createdAt: "asc" }, include: { author: true } },
      guestGrants: { include: { user: true }, orderBy: { createdAt: "asc" } },
      estimates: { orderBy: { version: "asc" }, include: { options: true, sections: { include: { lines: true } } } },
    },
  });
  if (!job || !canViewJob(actor, job.id)) notFound();
  const guest = user.role === "GUEST";
  const showCost = canSeeCost(actor);
  const history = canSeeAudit(actor) ? await prisma.auditLog.findMany({ where: { jobId: job.id }, include: { actor: true }, orderBy: { at: "desc" }, take: 40 }) : [];
  const team = guest ? [] : await prisma.user.findMany({ where: { orgId: user.orgId, active: true, role: { not: "GUEST" } }, orderBy: { name: "asc" } });
  const guests = canManageGuests(actor) ? await prisma.user.findMany({ where: { orgId: user.orgId, role: "GUEST" } }) : [];
  const next = TRANSITIONS[job.stage as Stage];

  return (
    <div>
      <PageHeader
        crumbs={[{ href: "/jobs", label: "Jobs" }]}
        title={<span className="flex items-center gap-3">#{job.number} {job.name} <StageBadge stage={job.stage} /></span>}
        subtitle={<>{job.client.name} · {job.property.street}, {job.property.city}, {job.property.state} {job.property.zip} · {job.jobType}</>}
      />
      <ErrorBanner error={error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {!guest && canManageJobs(actor) && next.length > 0 && (
            <Card title="Move this job">
              <div className="grid gap-3 md:grid-cols-2">
                {next.map((to) => (
                  <form key={to} action={transitionAction} className="rounded-md border border-stone-200 p-3">
                    <input type="hidden" name="jobId" value={job.id} />
                    <input type="hidden" name="to" value={to} />
                    <div className="mb-2 text-sm font-medium">{to === "LOST" ? "Mark lost" : job.stage === "LOST" ? "Reopen to " + STAGE_LABEL[to] : (isBackward(job.stage, to) ? "Back to " : "→ ") + STAGE_LABEL[to]}</div>
                    {to === "LOST" && (
                      <select name="lostReason" className="inp mb-2 w-full" required defaultValue="">
                        <option value="" disabled>Why was it lost?</option>
                        {LOST_REASONS.map((r) => <option key={r} value={r}>{r.replace(/_/g, " ").toLowerCase()}</option>)}
                      </select>
                    )}
                    <input name="reason" className="inp mb-2 w-full" placeholder={to === "LOST" || isBackward(job.stage, to) || job.stage === "LOST" ? "Reason (required)" : "Note (optional)"} />
                    <button className={to === "LOST" ? "btn-ghost" : "btn"}>{to === "LOST" ? "Mark lost" : "Move"}</button>
                  </form>
                ))}
              </div>
            </Card>
          )}

          {(!guest || hasJobScope(actor, job.id, "VIEW_SCOPE")) && (
            <Card title="Estimates" actions={!guest && canEditEstimate(actor) && <form action={createEstimateAction}><input type="hidden" name="jobId" value={job.id} /><button className="btn-ghost">New estimate</button></form>}>
              {job.estimates.length === 0 ? <Empty>No estimate yet.</Empty> : (
                <table className="tbl">
                  <thead><tr><th>Estimate</th><th>Status</th>{showCost && <th className="num">Cost</th>}{!guest && <th className="num">Price</th>}{showCost && <th className="num">Margin</th>}<th></th></tr></thead>
                  <tbody>
                    {job.estimates.map((e) => {
                      const t = estimateTotals(e.sections.map((s) => ({ id: s.id, optionId: s.optionId, lines: s.lines.map((l) => ({ ...l, quantity: Number(l.quantity) })) })), e.options).base;
                      const low = t.marginBps != null && t.marginBps < user.org.targetMarginBps;
                      return (
                        <tr key={e.id}>
                          <td><Link className="font-medium hover:underline" href={`/jobs/${job.id}/estimates/${e.id}`}>{e.name}</Link> {e.isPrimary && <Badge tone="green">primary</Badge>}</td>
                          <td><Badge tone={e.status === "LOCKED" ? "amber" : "stone"}>{e.status.toLowerCase()}</Badge></td>
                          {showCost && <td className="num">{fmtMoney(t.costCents)}</td>}
                          {!guest && <td className="num font-medium">{fmtMoney(t.priceCents)}</td>}
                          {showCost && <td className={`num ${low ? "text-red-700" : ""}`}>{fmtPct(t.marginBps)}</td>}
                          <td className="num">{!guest && !e.isPrimary && canEditEstimate(actor) && <form action={setPrimaryEstimateAction}><input type="hidden" name="estimateId" value={e.id} /><button className="text-xs underline">make primary</button></form>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Card>
          )}

          <Card title={`Files (${job.attachments.length})`}>
            {hasJobScope(actor, job.id, "UPLOAD_FILES") && (
              <form action={uploadAttachmentAction} className="mb-3 flex flex-wrap items-center gap-2">
                <input type="hidden" name="jobId" value={job.id} />
                <input type="file" name="file" multiple className="text-sm" />
                <select name="kind" className="inp"><option value="PHOTO">Photo</option><option value="DESIGN">Design</option><option value="PLAN">Plan</option><option value="DOCUMENT">Document</option><option value="OTHER">Other</option></select>
                <button className="btn-ghost">Upload</button>
              </form>
            )}
            {job.attachments.length === 0 ? <Empty>No files yet.</Empty> : (
              <table className="tbl">
                <tbody>
                  {job.attachments.map((a) => (
                    <tr key={a.id}>
                      <td><a className="font-medium hover:underline" href={`/api/files/${a.id}`} target="_blank">{a.filename}</a></td>
                      <td><Badge>{a.kind.toLowerCase()}</Badge></td>
                      <td className="text-stone-500">{a.uploader.name}{a.uploader.role === "GUEST" ? " (guest)" : ""}</td>
                      <td className="text-stone-500">{fmtDate(a.createdAt)}</td>
                      <td className="num text-stone-500">{fmtSize(a.sizeBytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Comments">
            <div className="space-y-3">
              {job.comments.map((c) => (
                <div key={c.id} className="text-sm">
                  <div className="text-xs text-stone-500"><span className="font-medium text-stone-700">{c.author.name}</span>{c.author.role === "GUEST" ? " (guest)" : ""} · {fmtDate(c.createdAt)}</div>
                  <div className="whitespace-pre-wrap">{c.body}</div>
                </div>
              ))}
              {job.comments.length === 0 && <div className="text-sm text-stone-500">No comments.</div>}
            </div>
            {hasJobScope(actor, job.id, "COMMENT") && (
              <form action={addCommentAction} className="mt-3 flex gap-2">
                <input type="hidden" name="jobId" value={job.id} />
                <input name="body" className="inp flex-1" placeholder="Add a comment" />
                <button className="btn-ghost">Post</button>
              </form>
            )}
          </Card>

          {history.length > 0 && (
            <Card title="Change history (audit log)">
              <table className="tbl">
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="whitespace-nowrap text-stone-500">{fmtDate(h.at)}</td>
                      <td>{h.actor?.name ?? "system"}</td>
                      <td><span className="font-medium">{h.entity}</span> {h.action}</td>
                      <td className="max-w-xs truncate font-mono text-xs text-stone-500" title={JSON.stringify(h.data)}>{h.data ? JSON.stringify(h.data) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {!guest && (
            <Card title="Lead details">
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                <dt className="text-stone-500">Source</dt><dd>{job.source.replace(/_/g, " ").toLowerCase()}{job.sourceDetail ? ` · ${job.sourceDetail}` : ""}</dd>
                <dt className="text-stone-500">Budget</dt><dd>{job.budgetLowCents != null ? `${fmtMoney(job.budgetLowCents, { decimals: false })}–${fmtMoney(job.budgetHighCents, { decimals: false })}` : "—"}</dd>
                <dt className="text-stone-500">Timing</dt><dd>{job.desiredTiming ?? "—"}</dd>
                <dt className="text-stone-500">Decision-maker</dt><dd>{job.decisionMakerPresent == null ? "—" : job.decisionMakerPresent ? "On the call" : "Not present"}</dd>
                <dt className="text-stone-500">In service area</dt><dd>{job.inServiceArea == null ? "—" : job.inServiceArea ? "Yes" : "No"}</dd>
                {job.lostReason && (<><dt className="text-stone-500">Lost reason</dt><dd className="text-red-700">{job.lostReason.toLowerCase()} {job.lostNote && `· ${job.lostNote}`}</dd></>)}
              </dl>
              {job.description && <p className="mt-3 text-sm text-stone-700">{job.description}</p>}
              <div className="mt-3 text-xs"><Link className="underline" href={`/clients/${job.clientId}`}>Client record</Link>{job.property.notes && <span className="text-stone-500"> · Site notes: {job.property.notes}</span>}</div>
            </Card>
          )}
          {guest && job.description && <Card title="Scope summary"><p className="text-sm">{job.description}</p></Card>}

          {!guest && (
            <Card title="Team">
              <form action={updateJobTeamAction} className="space-y-2 text-sm">
                <input type="hidden" name="jobId" value={job.id} />
                <div><label className="lbl">Salesperson</label><select className="inp w-full" name="salespersonId" defaultValue={job.salespersonId ?? ""}><option value="">Unassigned</option>{team.filter((u) => ["SALES", "OWNER"].includes(u.role)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
                <div><label className="lbl">Designer (staff)</label><select className="inp w-full" name="designerId" defaultValue={job.designerId ?? ""}><option value="">Unassigned</option>{team.filter((u) => ["DESIGNER", "OWNER"].includes(u.role)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
                {canManageJobs(actor) && <button className="btn-ghost">Save team</button>}
              </form>
            </Card>
          )}

          {canManageGuests(actor) && (
            <Card title="Guests on this job">
              <p className="mb-2 text-xs text-stone-500">Freelancers, subs and vendors. No seat needed. They see only this job and never see cost.</p>
              <ul className="mb-3 space-y-1 text-sm">
                {job.guestGrants.map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-2">
                    <span className={g.revokedAt ? "text-stone-400 line-through" : ""}>{g.user.name} <span className="text-xs text-stone-500">{g.scopes.map((s) => s.replace(/_/g, " ").toLowerCase()).join(", ")}</span></span>
                    {!g.revokedAt && <form action={revokeGuestAction}><input type="hidden" name="grantId" value={g.id} /><button className="btn-danger">revoke</button></form>}
                  </li>
                ))}
                {job.guestGrants.length === 0 && <li className="text-stone-500">None.</li>}
              </ul>
              <form action={grantGuestAction} className="space-y-2 text-sm">
                <input type="hidden" name="jobId" value={job.id} />
                <select name="userId" className="inp w-full" defaultValue=""><option value="">Invite new guest by email…</option>{guests.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.title})</option>)}</select>
                <input name="email" className="inp w-full" placeholder="email (for a new guest)" />
                <input name="name" className="inp w-full" placeholder="name (for a new guest)" />
                <div className="flex flex-wrap gap-3 text-xs">
                  {["VIEW_SCOPE", "UPLOAD_FILES", "COMMENT", "VIEW_SCHEDULE"].map((s) => <label key={s} className="flex items-center gap-1"><input type="checkbox" name="scopes" value={s} defaultChecked={s !== "VIEW_SCHEDULE"} />{s.replace(/_/g, " ").toLowerCase()}</label>)}
                </div>
                <button className="btn-ghost">Grant access</button>
              </form>
            </Card>
          )}

          <Card title="Lifecycle history">
            <ol className="space-y-2 text-sm">
              {job.stageEvents.map((e) => (
                <li key={e.id}>
                  <div><span className="font-medium">{e.fromStage ? `${STAGE_LABEL[e.fromStage]} → ` : ""}{STAGE_LABEL[e.toStage]}</span></div>
                  <div className="text-xs text-stone-500">{guest ? "" : `${e.actor.name} · `}{fmtDate(e.at)}{e.reason && !guest ? ` · ${e.reason}` : ""}</div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
