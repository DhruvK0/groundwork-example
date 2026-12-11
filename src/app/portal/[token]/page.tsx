import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentContract } from "@/lib/contract";
import { invoiceBalance } from "@/lib/billing";
import { fmtMoney } from "@/lib/money";
import { STAGE_LABEL } from "@/lib/lifecycle";
import { PublicShell } from "@/components/PublicShell";
import { ErrorBanner } from "@/components/ui";
import { clientCommentAction, reportIssueAction } from "../../act/public";

export const dynamic = "force-dynamic";

export default async function ClientPortal({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ reported?: string; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const client = await prisma.client.findUnique({ where: { portalToken: token }, include: { org: true, jobs: { orderBy: { number: "desc" }, include: { property: true, proposals: { where: { status: { not: "DRAFT" } } }, changeOrders: { where: { status: { in: ["SENT", "APPROVED"] } } }, invoices: { where: { status: { notIn: ["DRAFT", "VOID"] } } }, tasks: true, warrantyPeriod: true, attachments: { where: { OR: [{ kind: "DESIGN" }, { dailyLogId: { not: null } }] }, orderBy: { createdAt: "desc" }, include: { clientComments: true } } } } } });
  if (!client) notFound();
  return (
    <PublicShell org={client.org.name}>
      <ErrorBanner error={sp.error} />
      {sp.reported && <div className="mb-4 rounded bg-moss-50 p-3 text-sm">Thanks. We got your report and will be in touch to schedule a visit.</div>}
      <h1 className="text-2xl font-semibold">Hi {client.name}</h1>
      <div className="mt-4 space-y-6">
        {await Promise.all(client.jobs.map(async (j) => {
          const c = await currentContract(prisma, j.id);
          const done = j.tasks.filter((t) => t.status === "DONE").length;
          const bals = await Promise.all(j.invoices.map(async (i) => ({ i, ...(await invoiceBalance(prisma, i.id)) })));
          return (
            <section key={j.id} className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="flex justify-between"><h2 className="text-lg font-semibold">{j.name}</h2><span className="text-sm text-stone-600">{STAGE_LABEL[j.stage]}</span></div>
              <p className="text-sm text-stone-500">{j.property.street}, {j.property.city}</p>
              {c.baseline && <p className="mt-2 text-sm">Contract {fmtMoney(c.valueCents)}{c.coValueCents ? ` (includes ${fmtMoney(c.coValueCents)} in change orders)` : ""} · {j.tasks.length ? `${done} of ${j.tasks.length} work phases complete` : ""}</p>}
              <ul className="mt-2 space-y-1 text-sm">
                {j.proposals.map((p) => <li key={p.id}><a className="underline" href={`/p/${p.token}`}>Proposal #{p.number}</a> · {p.status.toLowerCase()}</li>)}
                {j.changeOrders.map((co) => <li key={co.id}><a className="underline" href={`/co/${co.token}`}>Change order #{co.number}: {co.title}</a> · {co.status === "SENT" ? <b className="text-amber-700">needs your approval</b> : "approved"}</li>)}
                {bals.map(({ i, balance }) => <li key={i.id}><a className="underline" href={`/pay/${i.token}`}>Invoice #{i.number}</a> · {balance > 0 ? <b>{fmtMoney(balance)} due</b> : "paid"}</li>)}
              </ul>
              {j.attachments.length > 0 && (
                <div className="mt-3">
                  <div className="text-sm font-medium">Designs and progress photos</div>
                  <div className="mt-1 space-y-2">
                    {j.attachments.slice(0, 8).map((a) => (
                      <div key={a.id} className="rounded border border-stone-100 p-2 text-sm">
                        <a className="underline" href={`/api/files/${a.id}?t=${token}`} target="_blank">{a.filename}</a> <span className="text-xs text-stone-500">{a.kind === "DESIGN" ? `design v${a.version}` : "progress photo"}</span>
                        {a.clientComments.map((c) => <div key={c.id} className="text-xs text-stone-600">💬 {c.body}</div>)}
                        {a.kind === "DESIGN" && <form action={clientCommentAction} className="mt-1 flex gap-1"><input type="hidden" name="portal" value={token} /><input type="hidden" name="attachmentId" value={a.id} /><input className="inp flex-1" name="body" placeholder="Comment on this design" /><button className="btn-ghost">Send</button></form>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {j.warrantyPeriod && (
                <form action={reportIssueAction} className="mt-3 space-y-1 rounded bg-stone-50 p-2 text-sm">
                  <div>Warranty through {j.warrantyPeriod.endsAt.toLocaleDateString()}. Something not right?</div>
                  <input type="hidden" name="portal" value={token} /><input type="hidden" name="jobId" value={j.id} />
                  <textarea className="inp w-full" name="issue" rows={2} placeholder="Describe the issue" />
                  <button className="btn-ghost">Report an issue</button>
                </form>
              )}
            </section>
          );
        }))}
      </div>
    </PublicShell>
  );
}
