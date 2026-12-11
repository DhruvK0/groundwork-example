import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost } from "@/lib/permissions";
import { Card, Badge, ErrorBanner, Stat } from "@/components/ui";
import { AssemblyPicker } from "@/components/AssemblyPicker";
import { ItemPicker } from "@/components/ItemPicker";
import { fmtMoney, fmtQty, fmtPct } from "@/lib/money";
import { coLineLike, linesTotals, laborHours, type Snapshot } from "@/lib/contract";
import { rollupLines } from "@/lib/estimate-math";
import { updateCoAction, coAddAssemblyAction, coAddItemAction, coAddMiscAction, coRemoveLineAction, coDeleteLineAction, sendCoAction, approveCoInternalAction, voidCoAction } from "../../../../../../act/co";

const TONE = { DRAFT: "stone", SENT: "amber", APPROVED: "green", REJECTED: "red", VOID: "stone" } as const;

export default async function CoPage({ params, searchParams }: { params: Promise<{ id: string; coId: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id, coId } = await params;
  const { error } = await searchParams;
  const co = await prisma.changeOrder.findFirstOrThrow({ where: { id: coId, jobId: id, job: { orgId: user.orgId } }, include: { lines: { orderBy: [{ sort: "asc" }, { id: "asc" }] }, job: { include: { contractBaseline: true } }, tasks: true, billingItems: { include: { invoice: true } } } });
  const cost = canSeeCost(actor);
  const edit = co.status === "DRAFT" && ["OWNER", "PM", "SALES", "ESTIMATOR"].includes(user.role);
  const ls = co.lines.map(coLineLike);
  const roll = rollupLines(ls);
  const t = linesTotals(ls);
  const hours = laborHours(ls);
  const sig = await prisma.signature.findFirst({ where: { entity: "ChangeOrder", entityId: co.id } });
  const snap = co.job.contractBaseline?.snapshot as unknown as Snapshot | undefined;
  const topBaseline = (snap?.sections ?? []).flatMap((s) => s.lines.filter((l) => !l.parentLineId).map((l) => ({ ...l, section: s.name })));
  let assemblies: { id: string; name: string; category: string; inputs: { key: string; label: string; unit: string | null; defaultValue: number }[] }[] = [];
  let items: { id: string; name: string; category: string; estUnit: string; sku: string | null }[] = [];
  if (edit) {
    const a = await prisma.assembly.findMany({ where: { orgId: user.orgId }, include: { inputs: { orderBy: { sort: "asc" } } }, orderBy: [{ category: "asc" }, { name: "asc" }] });
    assemblies = a.map((x) => ({ id: x.id, name: x.name, category: x.category, inputs: x.inputs.map((i) => ({ key: i.key, label: i.label, unit: i.unit, defaultValue: Number(i.defaultValue) })) }));
    items = await prisma.catalogItem.findMany({ where: { orgId: user.orgId, active: true }, select: { id: true, name: true, category: true, estUnit: true, sku: true }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  }
  const top = ls.filter((l) => !l.parentLineId);
  return (
    <div className="space-y-4">
      <ErrorBanner error={error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link href={`/jobs/${id}/changes`} className="text-xs text-stone-500 hover:underline">← Change orders</Link>
          <h2 className="text-lg font-semibold">Change order #{co.number}: {co.title} <Badge tone={TONE[co.status]}>{co.status}</Badge></h2>
          {co.reason && <p className="text-sm text-stone-600 whitespace-pre-line">{co.reason}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {edit && <form action={sendCoAction}><input type="hidden" name="id" value={co.id} /><button className="btn">Send to client</button></form>}
          {co.status === "SENT" && <a className="btn-ghost" href={`/co/${co.token}`} target="_blank">Client approval page</a>}
          {co.status === "SENT" && ["OWNER", "PM"].includes(user.role) && <form action={approveCoInternalAction}><input type="hidden" name="id" value={co.id} /><button className="btn-ghost">Record in-person approval</button></form>}
          {["DRAFT", "SENT"].includes(co.status) && <form action={voidCoAction}><input type="hidden" name="id" value={co.id} /><button className="btn-ghost">Void</button></form>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Price change" value={fmtMoney(t.priceCents)} />
        {cost && <Stat label="Cost change" value={fmtMoney(t.costCents)} />}
        {cost && <Stat label="Margin on change" value={fmtPct(t.priceCents ? Math.round(((t.priceCents - t.costCents) / t.priceCents) * 10000) : null)} />}
        <Stat label="Labor hours" value={fmtQty(hours, 1)} />
        <Stat label="Schedule impact" value={`${co.scheduleImpactDays} days`} />
      </div>

      {edit && (
        <Card title="Details">
          <form action={updateCoAction} className="flex flex-wrap gap-2 text-sm">
            <input type="hidden" name="id" value={co.id} />
            <input className="inp flex-1" name="title" defaultValue={co.title} />
            <input className="inp flex-1" name="reason" defaultValue={co.reason ?? ""} placeholder="Reason" />
            <input className="inp w-20" name="days" defaultValue={co.scheduleImpactDays} />
            <select className="inp" name="billing" defaultValue={co.billing}><option value="NEXT_INVOICE">Bill with next milestone</option><option value="ON_APPROVAL">Invoice on approval</option></select>
            <button className="btn-ghost">Save</button>
          </form>
        </Card>
      )}

      <Card title="Lines">
        <table className="tbl">
          <thead><tr><th>Section</th><th>Description</th><th className="num">Qty</th>{cost && <th className="num">Cost</th>}<th className="num">Price</th>{edit && <th />}</tr></thead>
          <tbody>
            {top.map((l) => {
              const r = roll.get(l.id)!;
              const src = co.lines.find((x) => x.id === l.id)!;
              return (
                <tr key={l.id}>
                  <td className="text-stone-500">{src.section}</td>
                  <td>{l.description}{ls.some((k) => k.parentLineId === l.id) && <span className="ml-1 text-xs text-stone-400">({ls.filter((k) => k.parentLineId === l.id).length} parts)</span>}</td>
                  <td className="num">{fmtQty(l.quantity)} {l.unit}</td>
                  {cost && <td className="num">{fmtMoney(r.costCents)}</td>}
                  <td className={`num ${r.priceCents < 0 ? "text-red-700" : ""}`}>{fmtMoney(r.priceCents)}</td>
                  {edit && <td><form action={coDeleteLineAction}><input type="hidden" name="id" value={co.id} /><input type="hidden" name="lineId" value={l.id} /><button className="text-xs text-stone-500 underline">delete</button></form></td>}
                </tr>
              );
            })}
            {top.length === 0 && <tr><td colSpan={6} className="text-stone-500">No lines yet. Add or remove scope below.</td></tr>}
          </tbody>
        </table>
      </Card>

      {edit && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Add scope">
            <div className="space-y-4 text-sm">
              <AssemblyPicker assemblies={assemblies} sectionId={co.id} hiddenName="id" action={coAddAssemblyAction} />
              <ItemPicker items={items} sectionId={co.id} hiddenName="id" action={coAddItemAction} />
              <form action={coAddMiscAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={co.id} />
                <input className="inp flex-1" name="description" placeholder="Misc. line (e.g. haul extra spoils)" required />
                <select className="inp" name="type">{["LABOR", "MATERIAL", "EQUIPMENT", "SUB", "OTHER"].map((x) => <option key={x}>{x}</option>)}</select>
                <input className="inp w-16" name="quantity" defaultValue={1} />
                <input className="inp w-14" name="unit" defaultValue="ls" />
                <input className="inp w-24" name="unitCost" placeholder="unit cost" />
                <input className="inp w-20" name="markup" placeholder="markup %" />
                <button className="btn-ghost">Add</button>
              </form>
            </div>
          </Card>
          <Card title="Remove signed scope (credit)">
            <form action={coRemoveLineAction} className="flex flex-wrap gap-2 text-sm">
              <input type="hidden" name="id" value={co.id} />
              <select className="inp max-w-md flex-1" name="lineId" required>{topBaseline.map((l) => <option key={l.id} value={l.id}>{l.section}: {l.description} ({fmtQty(l.quantity)} {l.unit})</option>)}</select>
              <input className="inp w-20" name="pct" defaultValue={100} title="% of the line to remove" />
              <span className="self-center text-xs text-stone-500">%</span>
              <button className="btn-ghost">Credit</button>
            </form>
            <p className="mt-2 text-xs text-stone-500">Credits use the prices the client signed, not today&apos;s catalog prices.</p>
          </Card>
        </div>
      )}

      {co.status === "APPROVED" && (
        <Card title="What approval changed">
          <ul className="list-disc pl-5 text-sm">
            <li>Contract value up {fmtMoney(t.priceCents)}{sig ? `; signed by ${sig.signerName} on ${sig.signedAt.toLocaleDateString()}` : "; approved in person"}.</li>
            {co.tasks.map((x) => <li key={x.id}>Task added: {x.title} ({fmtQty(Number(x.estimatedHours), 1)} h).</li>)}
            {co.scheduleImpactDays > 0 && <li>Schedule extended {co.scheduleImpactDays} days.</li>}
            {co.billingItems.map((b) => <li key={b.id}>Billing: {fmtMoney(b.amountCents)} {b.invoice ? `on invoice #${b.invoice.number}` : b.attachToId ? "rides on the next milestone invoice" : "pending"}.</li>)}
            <li>Purchase list now includes the added materials.</li>
          </ul>
        </Card>
      )}
    </div>
  );
}
