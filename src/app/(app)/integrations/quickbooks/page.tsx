import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Card, Stat, Badge } from "@/components/ui";
import { qboMode } from "@/lib/qbo";
import { qboSettingsAction, qboSyncAllAction } from "../../../act/money";

export default async function QuickBooks() {
  const user = await requireUser();
  if (!["OWNER", "OFFICE"].includes(user.role)) redirect("/");
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.orgId } });
  const mode = qboMode(org);
  const syncs = await prisma.integrationSync.findMany({ where: { orgId: user.orgId }, orderBy: { syncedAt: "desc" }, take: 100 });
  const counts = await prisma.integrationSync.groupBy({ by: ["entity", "status"], where: { orgId: user.orgId }, _count: true });
  const map = (org.qboItemMap ?? {}) as Record<string, string>;
  const n = (e: string, s = "OK") => counts.find((c) => c.entity === e && c.status === s)?._count ?? 0;
  return (
    <div>
      <PageHeader title="QuickBooks Online" subtitle="QuickBooks stays your books. Groundwork pushes customers, invoices, payments, vendors and bills, and pulls payments recorded in QuickBooks." actions={<form action={qboSyncAllAction}><button className="btn">Sync now</button></form>} />
      <div className={`mb-4 rounded-md border px-3 py-2 text-sm ${mode === "LIVE" ? "border-moss-100 bg-moss-50 text-moss-700" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
        {mode === "LIVE" ? <>Connected to company {org.qboRealmId} ({process.env.QBO_ENV === "production" ? "production" : "sandbox"}).</> : <>Simulated mode: no QuickBooks connection is configured, so each sync is recorded with exactly the payload that would be sent, and a placeholder id. Set <code>QBO_CLIENT_ID</code> and <code>QBO_CLIENT_SECRET</code>, then add the company id and refresh token below.</>}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {["Customer", "Invoice", "Payment", "Vendor", "Bill"].map((e) => <Stat key={e} label={`${e}s`} value={n(e)} sub={n(e, "ERROR") ? `${n(e, "ERROR")} errors` : "synced"} warn={n(e, "ERROR") > 0} />)}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Connection and mapping">
          {user.role === "OWNER" ? (
            <form action={qboSettingsAction} className="space-y-2 text-sm">
              <label className="block text-xs text-stone-600">Company (realm) id<input className="inp mt-1 w-full" name="realmId" defaultValue={org.qboRealmId ?? ""} /></label>
              <label className="block text-xs text-stone-600">OAuth refresh token {org.qboRefreshToken && <Badge tone="green">saved</Badge>}<input className="inp mt-1 w-full" name="refreshToken" type="password" placeholder={org.qboRefreshToken ? "leave blank to keep" : ""} /></label>
              <div className="pt-2 text-xs font-semibold uppercase text-stone-500">QuickBooks item / account ids</div>
              {[["CONTRACT", "Contract revenue item"], ["RETAINAGE", "Retainage item"], ["ACCT_MATERIAL", "Materials expense account"], ["ACCT_SUB", "Subcontractor account"], ["ACCT_EQUIPMENT", "Equipment account"], ["ACCT_OTHER", "Other job cost account"]].map(([k, l]) => (
                <label key={k} className="flex items-center justify-between gap-2 text-xs text-stone-600">{l}<input className="inp w-24" name={k} defaultValue={map[k] ?? ""} /></label>
              ))}
              <button className="btn-ghost">Save</button>
            </form>
          ) : <p className="text-sm text-stone-500">Only the owner can change the connection.</p>}
        </Card>
        <Card title="Sync log" className="lg:col-span-2">
          <div className="max-h-[480px] overflow-auto">
            <table className="tbl">
              <thead><tr><th>When</th><th>Record</th><th>Direction</th><th>QuickBooks id</th><th>Status</th></tr></thead>
              <tbody>
                {syncs.map((s) => (
                  <tr key={s.id}>
                    <td className="text-xs">{s.syncedAt.toLocaleString()}</td>
                    <td>{s.entity}</td>
                    <td className="text-xs">{s.direction.toLowerCase()} · {s.mode.toLowerCase()}</td>
                    <td className="font-mono text-xs">{s.externalId ?? "—"}</td>
                    <td>{s.status === "OK" ? <Badge tone="green">ok</Badge> : <span title={s.error ?? ""}><Badge tone="red">error</Badge></span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
