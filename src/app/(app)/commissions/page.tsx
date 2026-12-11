import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Card, Stat, Badge, Empty } from "@/components/ui";
import { fmtMoney, fmtPct } from "@/lib/money";
import { commissionRuleAction, payCommissionsAction } from "../../act/money";

export default async function Commissions() {
  const user = await requireUser();
  if (!["OWNER", "OFFICE", "SALES"].includes(user.role)) redirect("/");
  const mineOnly = user.role === "SALES";
  const accruals = await prisma.commissionAccrual.findMany({ where: { job: { orgId: user.orgId }, ...(mineOnly ? { userId: user.id } : {}) }, include: { user: true, job: true, rule: true }, orderBy: { earnedAt: "desc" } });
  const rules = await prisma.commissionRule.findMany({ where: { user: { orgId: user.orgId }, active: true, ...(mineOnly ? { userId: user.id } : {}) }, include: { user: true } });
  const people = await prisma.user.findMany({ where: { orgId: user.orgId, role: { in: ["SALES", "OWNER", "DESIGNER", "ESTIMATOR"] } }, orderBy: { name: "asc" } });
  const owed = accruals.filter((a) => !a.paidAt);
  const byPerson = new Map<string, { name: string; owed: number; paid: number }>();
  for (const a of accruals) { const r = byPerson.get(a.userId) ?? { name: a.user.name, owed: 0, paid: 0 }; if (a.paidAt) r.paid += a.amountCents; else r.owed += a.amountCents; byPerson.set(a.userId, r); }
  const office = ["OWNER", "OFFICE"].includes(user.role);
  return (
    <div>
      <PageHeader title="Commissions" subtitle="Accrued automatically when a contract or change order is signed, or when the client pays, per each person's rule." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Owed" value={fmtMoney(owed.reduce((a, x) => a + x.amountCents, 0))} sub={`${owed.length} accruals`} />
        {[...byPerson.values()].map((p) => <Stat key={p.name} label={p.name} value={fmtMoney(p.owed)} sub={`owed · ${fmtMoney(p.paid)} paid`} />)}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Accruals" className="lg:col-span-2">
          {accruals.length === 0 ? <Empty>No commissions yet.</Empty> : (
            <form action={payCommissionsAction}>
              <table className="tbl">
                <thead><tr>{office && <th />}<th>Person</th><th>Job</th><th>Source</th><th className="num">Basis</th><th className="num">Commission</th><th>Status</th></tr></thead>
                <tbody>
                  {accruals.map((a) => (
                    <tr key={a.id}>
                      {office && <td>{!a.paidAt && <input type="checkbox" name="id" value={a.id} />}</td>}
                      <td>{a.user.name}</td>
                      <td><Link className="hover:underline" href={`/jobs/${a.jobId}/money`}>#{a.job.number} {a.job.name}</Link></td>
                      <td className="text-xs">{a.source.startsWith("payment") ? "client payment" : a.source.startsWith("change_order") ? "change order" : "contract signed"} · {a.earnedAt.toLocaleDateString()}</td>
                      <td className="num">{fmtMoney(a.basisCents)}</td>
                      <td className="num">{fmtMoney(a.amountCents)}</td>
                      <td>{a.paidAt ? <Badge tone="green">paid {a.paidAt.toLocaleDateString()}</Badge> : <Badge tone="amber">owed</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {office && <button className="btn mt-3">Mark selected paid</button>}
            </form>
          )}
        </Card>
        <Card title="Rules">
          <ul className="mb-3 space-y-2 text-sm">
            {rules.map((r) => <li key={r.id}><b>{r.user.name}</b>: {fmtPct(r.rateBps)} of {r.basis === "PRICE" ? "contract price" : "gross profit"}, {r.trigger === "ON_SIGNING" ? "when signed" : "as collected"}{r.minMarginBps != null ? `, only if margin ≥ ${fmtPct(r.minMarginBps)}` : ""}</li>)}
            {rules.length === 0 && <li className="text-stone-500">No rules.</li>}
          </ul>
          {user.role === "OWNER" && (
            <form action={commissionRuleAction} className="space-y-2 border-t border-stone-100 pt-3 text-sm">
              <select className="inp w-full" name="userId">{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <div className="flex gap-2"><input className="inp w-20" name="rate" placeholder="rate %" required /><select className="inp flex-1" name="basis"><option value="PRICE">of price</option><option value="GROSS_PROFIT">of gross profit</option></select></div>
              <div className="flex gap-2"><select className="inp flex-1" name="trigger"><option value="ON_SIGNING">on signing</option><option value="ON_COLLECTION">on collection</option></select><input className="inp w-28" name="minMargin" placeholder="min margin %" /></div>
              <button className="btn-ghost">Save rule</button>
              <p className="text-xs text-stone-500">Replaces this person&apos;s rule for the same trigger. Past accruals keep their old rule.</p>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
