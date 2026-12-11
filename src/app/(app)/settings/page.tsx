import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { updateOrgAction } from "../../actions";
import { paymentSettingsAction, crewAction, rateAction, warrantySettingsAction } from "../../act/money";
import { DEFAULT_WARRANTY_MONTHS } from "@/lib/closeout";
import { fmtMoney } from "@/lib/money";
import { Card, PageHeader, Badge } from "@/components/ui";
import { markupForMarginBps } from "@/lib/estimate-math";
import { fmtPct } from "@/lib/money";

export default async function Settings() {
  const user = await requireUser();
  if (!["OWNER", "OFFICE"].includes(user.role)) redirect("/");
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.orgId } });
  const crews = await prisma.crew.findMany({ where: { orgId: user.orgId }, include: { members: { include: { user: true } } }, orderBy: { name: "asc" } });
  const owner = user.role === "OWNER";
  const wm = { ...DEFAULT_WARRANTY_MONTHS, ...((org.warrantyMonths ?? {}) as Record<string, number>) };
  const users = await prisma.user.findMany({ where: { orgId: user.orgId }, include: { guestGrants: { where: { revokedAt: null }, include: { job: true } } }, orderBy: [{ role: "asc" }, { name: "asc" }] });
  return (
    <div>
      <PageHeader title="Team & settings" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="People" className="lg:col-span-2">
          <table className="tbl">
            <thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Access</th><th>Burdened rate / h</th></tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id}><td>{u.name}<div className="text-xs text-stone-500">{u.title}</div></td><td><Badge tone={u.role === "GUEST" ? "amber" : "stone"}>{u.role.toLowerCase()}</Badge></td><td className="text-stone-600">{u.email}</td>
                <td className="text-xs text-stone-600">{u.role === "GUEST" ? (u.guestGrants.map((g) => `#${g.job.number}`).join(", ") || "no jobs") + " · no seat" : "all jobs"}</td>
                <td>{u.role === "GUEST" ? "—" : (
                  <form action={rateAction} className="flex gap-1"><input type="hidden" name="userId" value={u.id} /><input className="inp w-20 py-0.5 text-xs" name="rate" defaultValue={u.burdenedRateCents != null ? (u.burdenedRateCents / 100).toFixed(2) : ""} placeholder="$" /><button className="text-xs underline">set</button></form>
                )}</td></tr>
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

        <Card title="Crews" className="lg:col-span-2">
          <div className="space-y-3 text-sm">
            {crews.map((c) => (
              <form key={c.id} action={crewAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={c.id} />
                <input type="color" name="color" defaultValue={c.color} className="h-7 w-8" />
                <input className="inp w-36" name="name" defaultValue={c.name} />
                <input className="inp w-16" name="hoursPerWeek" defaultValue={c.hoursPerWeek} title="Crew hours per week" /><span className="text-xs text-stone-500">h/wk</span>
                <span className="text-xs text-stone-600">{c.members.map((m) => m.user.name).join(", ") || "no members"}</span>
                <select className="inp text-xs" name="addUserId" defaultValue=""><option value="">add member…</option>{users.filter((u) => u.role === "CREW" && !c.members.some((m) => m.userId === u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
                <button className="btn-ghost text-xs">Save</button>
              </form>
            ))}
            <form action={crewAction} className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
              <input type="color" name="color" defaultValue="#7c5c3c" className="h-7 w-8" /><input className="inp w-36" name="name" placeholder="New crew" required /><input className="inp w-16" name="hoursPerWeek" defaultValue={120} /><button className="btn-ghost text-xs">Add crew</button>
            </form>
          </div>
        </Card>

        <Card title="Payments and fees">
          <form action={paymentSettingsAction} className="space-y-2 text-sm">
            <label className="flex items-center justify-between gap-2">Deposit (% of contract)<input className="inp w-20" name="deposit" defaultValue={org.depositBps / 100} disabled={!owner} /></label>
            <label className="flex items-center justify-between gap-2">Card fee %<input className="inp w-20" name="cardPct" defaultValue={org.cardFeeBps / 100} disabled={!owner} /></label>
            <label className="flex items-center justify-between gap-2">Card fee fixed $<input className="inp w-20" name="cardFixed" defaultValue={(org.cardFeeFixedCents / 100).toFixed(2)} disabled={!owner} /></label>
            <label className="flex items-center justify-between gap-2">ACH fee %<input className="inp w-20" name="achPct" defaultValue={org.achFeeBps / 100} disabled={!owner} /></label>
            <label className="flex items-center justify-between gap-2">ACH fee cap $<input className="inp w-20" name="achCap" defaultValue={(org.achFeeCapCents / 100).toFixed(2)} disabled={!owner} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" name="passCardFees" defaultChecked={org.passCardFees} disabled={!owner} /> Pass processing fees to the client</label>
            <p className="text-xs text-stone-500">Card surcharges are restricted in some states and capped by card network rules. Check yours before turning this on. Example on {fmtMoney(1000000, { decimals: false })}: card {fmtMoney(Math.round(1000000 * org.cardFeeBps / 10000) + org.cardFeeFixedCents)}, ACH {fmtMoney(Math.min(org.achFeeCapCents, Math.round(1000000 * org.achFeeBps / 10000)))}.</p>
            <label className="block">Proposal terms<textarea className="inp mt-1 h-24 w-full text-xs" name="terms" defaultValue={org.proposalTerms ?? ""} disabled={!owner} placeholder="Leave blank for the default terms" /></label>
            {owner && <button className="btn-ghost">Save</button>}
          </form>
        </Card>

        <Card title="Warranty length by job type">
          <form action={warrantySettingsAction} className="space-y-1 text-sm">
            {Object.entries(wm).map(([k, v]) => <label key={k} className="flex items-center justify-between gap-2">{k}<span><input className="inp w-16" name={`w_${k}`} defaultValue={v} disabled={!owner} /> mo</span></label>)}
            {owner && <button className="btn-ghost mt-2">Save</button>}
          </form>
        </Card>

        <Card title="Lead capture">
          <p className="text-sm">Web lead form for your website: <a className="text-moss-700 underline" href={`/f/${org.slug}`} target="_blank">/f/{org.slug}</a></p>
          <p className="mt-2 text-sm">Bulk import: <a className="text-moss-700 underline" href="/pipeline/import">CSV import</a></p>
          <p className="mt-2 text-sm">Accounting: <a className="text-moss-700 underline" href="/integrations/quickbooks">QuickBooks Online</a></p>
        </Card>
      </div>
    </div>
  );
}
