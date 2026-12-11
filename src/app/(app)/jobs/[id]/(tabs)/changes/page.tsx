import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost } from "@/lib/permissions";
import { Card, Badge, Empty, ErrorBanner, Stat } from "@/components/ui";
import { fmtMoney, fmtPct } from "@/lib/money";
import { currentContract } from "@/lib/contract";
import { CHANGE_ORDER_STAGES, type Stage } from "@/lib/lifecycle";
import { createCoAction } from "../../../../../act/co";

const TONE = { DRAFT: "stone", SENT: "amber", APPROVED: "green", REJECTED: "red", VOID: "stone" } as const;

export default async function ChangesTab({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id } = await params;
  const { error } = await searchParams;
  const job = await prisma.job.findFirstOrThrow({ where: { id, orgId: user.orgId } });
  const c = await currentContract(prisma, id);
  const cost = canSeeCost(actor);
  const can = ["OWNER", "PM", "SALES", "ESTIMATOR"].includes(user.role) && CHANGE_ORDER_STAGES.includes(job.stage as Stage);
  if (!c.baseline) return <Empty>Change orders apply once there is a signed contract.</Empty>;
  return (
    <div className="space-y-4">
      <ErrorBanner error={error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Signed contract" value={fmtMoney(c.baseValueCents)} />
        <Stat label="Approved changes" value={fmtMoney(c.coValueCents)} sub={`${c.changeOrders.filter((x) => x.co.status === "APPROVED").length} approved`} />
        <Stat label="Current contract" value={fmtMoney(c.valueCents)} />
        {cost && <Stat label="Est. margin" value={fmtPct(c.estMarginBps)} />}
      </div>
      <Card title="Change orders">
        {c.changeOrders.length === 0 ? <Empty>No change orders.</Empty> : (
          <table className="tbl">
            <thead><tr><th>#</th><th>Title</th><th>Status</th><th className="num">Schedule</th><th className="num">Price</th>{cost && <th className="num">Cost</th>}</tr></thead>
            <tbody>
              {c.changeOrders.map(({ co, totals }) => (
                <tr key={co.id}>
                  <td>{co.number}</td>
                  <td><Link className="text-moss-700 hover:underline" href={`/jobs/${id}/changes/${co.id}`}>{co.title}</Link></td>
                  <td><Badge tone={TONE[co.status]}>{co.status}</Badge></td>
                  <td className="num">{co.scheduleImpactDays ? `+${co.scheduleImpactDays} d` : "—"}</td>
                  <td className="num">{fmtMoney(totals.priceCents)}</td>
                  {cost && <td className="num">{fmtMoney(totals.costCents)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {can ? (
        <Card title="New change order">
          <form action={createCoAction} className="flex flex-wrap gap-2 text-sm">
            <input type="hidden" name="jobId" value={id} />
            <input className="inp flex-1" name="title" placeholder="Add seat wall at patio edge" required />
            <input className="inp flex-1" name="reason" placeholder="Reason (client request, site condition…)" />
            <input className="inp w-24" name="days" placeholder="+ days" inputMode="numeric" />
            <select className="inp" name="billing"><option value="NEXT_INVOICE">Bill with next milestone</option><option value="ON_APPROVAL">Invoice on approval</option></select>
            <button className="btn">Create</button>
          </form>
        </Card>
      ) : <p className="text-xs text-stone-500">New change orders can be created while the job is scheduled through substantially complete.</p>}
    </div>
  );
}
