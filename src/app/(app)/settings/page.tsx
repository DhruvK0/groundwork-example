import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { updateOrgAction } from "../../actions";
import { Card, PageHeader, Badge } from "@/components/ui";
import { markupForMarginBps } from "@/lib/estimate-math";
import { fmtPct } from "@/lib/money";

export default async function Settings() {
  const user = await requireUser();
  if (!["OWNER", "OFFICE"].includes(user.role)) redirect("/");
  const users = await prisma.user.findMany({ where: { orgId: user.orgId }, include: { guestGrants: { where: { revokedAt: null }, include: { job: true } } }, orderBy: [{ role: "asc" }, { name: "asc" }] });
  return (
    <div>
      <PageHeader title="Team & settings" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="People" className="lg:col-span-2">
          <table className="tbl">
            <thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Access</th></tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id}><td>{u.name}<div className="text-xs text-stone-500">{u.title}</div></td><td><Badge tone={u.role === "GUEST" ? "amber" : "stone"}>{u.role.toLowerCase()}</Badge></td><td className="text-stone-600">{u.email}</td>
                <td className="text-xs text-stone-600">{u.role === "GUEST" ? (u.guestGrants.map((g) => `#${g.job.number}`).join(", ") || "no jobs") + " · no seat" : "all jobs"}</td></tr>
            ))}</tbody>
          </table>
        </Card>
        <Card title="Pricing">
          <form action={updateOrgAction} className="space-y-2 text-sm">
            <div><label className="lbl">Company name</label><input className="inp w-full" name="name" defaultValue={user.org.name} disabled={user.role !== "OWNER"} /></div>
            <div><label className="lbl">Target gross margin (%)</label><input className="inp w-24" name="targetMargin" defaultValue={user.org.targetMarginBps / 100} disabled={user.role !== "OWNER"} /></div>
            <p className="text-xs text-stone-500">A {fmtPct(user.org.targetMarginBps)} margin needs a {fmtPct(markupForMarginBps(user.org.targetMarginBps))} markup on cost. Estimates below target are flagged.</p>
            {user.role === "OWNER" && <button className="btn-ghost">Save</button>}
          </form>
        </Card>
      </div>
    </div>
  );
}
