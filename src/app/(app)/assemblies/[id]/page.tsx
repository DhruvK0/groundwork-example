import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canEditCatalog, canSeeCost } from "@/lib/permissions";
import { expandAssembly, lineTotals, sum, purchaseList } from "@/lib/estimate-math";
import { conversionEdges } from "@/lib/services";
import { UNIVERSAL_CONVERSIONS } from "@/lib/units";
import { fmtMoney, fmtPct, fmtQty } from "@/lib/money";
import { Card, PageHeader, Stat, ErrorBanner } from "@/components/ui";
import { addAssemblyInputAction, addComponentAction, updateComponentAction, deleteComponentAction } from "../../../actions";

export default async function AssemblyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const actor = toActor(user);
  if (!canSeeCost(actor)) redirect("/jobs");
  const { id } = await params;
  const sp = await searchParams;
  const a = await prisma.assembly.findFirst({ where: { id, orgId: user.orgId }, include: { inputs: { orderBy: { sort: "asc" } }, components: { orderBy: { sort: "asc" }, include: { item: { include: { preferredVendor: true } } } } } });
  if (!a) notFound();
  const canEdit = canEditCatalog(actor);
  const items = canEdit ? await prisma.catalogItem.findMany({ where: { orgId: user.orgId }, orderBy: [{ category: "asc" }, { name: "asc" }] }) : [];
  const vals: Record<string, number> = {};
  for (const i of a.inputs) vals[i.key] = sp[`in_${i.key}`] !== undefined && sp[`in_${i.key}`] !== "" ? Number(sp[`in_${i.key}`]) : Number(i.defaultValue);
  let drafts: ReturnType<typeof expandAssembly> = [];
  let calcError: string | null = null;
  try { drafts = expandAssembly({ inputs: a.inputs.map((i) => ({ key: i.key, defaultValue: Number(i.defaultValue) })), components: a.components }, vals); } catch (e) { calcError = (e as Error).message; }
  const lt = drafts.map((d) => lineTotals(d));
  const total = sum(lt);
  const primary = a.inputs[0];
  const edges = [...UNIVERSAL_CONVERSIONS, ...(await conversionEdges(prisma))];
  const buy = purchaseList(drafts.filter((d) => d.type === "MATERIAL").map((d, i) => {
    const it = a.components.find((c) => c.itemId === d.itemId)!.item;
    return { lineId: String(i), itemId: d.itemId, itemName: d.description, quantity: d.quantity, unit: d.unit, wasteBps: d.wasteBps, purchaseUnit: it.purchaseUnit, purchaseIncrement: Number(it.purchaseIncrement), vendorName: it.preferredVendor?.name ?? null, vendorUnitCostCents: null };
  }), edges);

  return (
    <div>
      <PageHeader title={a.name} subtitle={a.description} crumbs={[{ href: "/assemblies", label: "Assemblies" }]} />
      <ErrorBanner error={sp.error} />
      <Card title="Try it" className="mb-4">
        <form className="flex flex-wrap items-end gap-3">
          {a.inputs.map((i) => (
            <label key={i.key} className="text-xs text-stone-600">{i.label}{i.unit ? ` (${i.unit})` : ""} <span className="font-mono text-stone-400">{i.key}</span><br />
              <input className="inp w-24" name={`in_${i.key}`} defaultValue={vals[i.key]} />
            </label>
          ))}
          <button className="btn-ghost">Calculate</button>
        </form>
        {calcError && <p className="mt-2 text-sm text-red-700">{calcError}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Cost" value={fmtMoney(total.costCents)} />
          <Stat label="Price" value={fmtMoney(total.priceCents)} />
          <Stat label="Margin" value={fmtPct(total.marginBps)} warn={total.marginBps != null && total.marginBps < user.org.targetMarginBps} sub={`Target ${fmtPct(user.org.targetMarginBps)}`} />
          <Stat label={`Price per ${a.primaryUnit}`} value={primary && vals[primary.key] ? fmtMoney(Math.round(total.priceCents / vals[primary.key])) : "—"} sub="Result, not input" />
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Components" className="xl:col-span-2">
          <table className="tbl">
            <thead><tr><th>Item</th><th>Quantity formula</th><th className="num">Waste %</th><th className="num">Qty</th><th className="num">Cost</th><th className="num">Price</th><th></th></tr></thead>
            <tbody>
              {a.components.map((c, k) => {
                const fid = `c-${c.id}`;
                return (
                  <tr key={c.id}>
                    <td>{c.item.name}<div className="text-[10px] uppercase text-stone-400">{c.item.type.toLowerCase()} · {c.item.estUnit}</div><form id={fid} action={updateComponentAction}><input type="hidden" name="id" value={c.id} /></form></td>
                    <td>{canEdit ? <input form={fid} className="inp w-64 font-mono text-xs" name="qtyFormula" defaultValue={c.qtyFormula} /> : <span className="font-mono text-xs">{c.qtyFormula}</span>}</td>
                    <td className="num">{canEdit ? <input form={fid} className="inp w-14 text-right" name="waste" defaultValue={c.wasteBps / 100} /> : c.wasteBps / 100}</td>
                    <td className="num">{drafts[k] ? `${fmtQty(drafts[k].quantity)} ${c.item.estUnit}` : "—"}</td>
                    <td className="num">{lt[k] ? fmtMoney(lt[k].costCents) : "—"}</td>
                    <td className="num">{lt[k] ? fmtMoney(lt[k].priceCents) : "—"}</td>
                    <td className="num whitespace-nowrap">{canEdit && <><button form={fid} className="text-xs underline">save</button> <form action={deleteComponentAction} className="inline"><input type="hidden" name="id" value={c.id} /><button className="btn-danger">×</button></form></>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {canEdit && (
            <form action={addComponentAction} className="mt-3 flex flex-wrap items-end gap-2 border-t border-stone-100 pt-3">
              <input type="hidden" name="assemblyId" value={a.id} />
              <div><label className="lbl">Item</label><select className="inp max-w-xs" name="itemId" required>{items.map((i) => <option key={i.id} value={i.id}>{i.category}: {i.name} ({i.estUnit})</option>)}</select></div>
              <div><label className="lbl">Quantity formula</label><input className="inp w-56 font-mono text-xs" name="qtyFormula" required placeholder={`${primary?.key ?? "area"} * 0.1`} /></div>
              <div><label className="lbl">Waste %</label><input className="inp w-14" name="waste" defaultValue={0} /></div>
              <button className="btn-ghost">Add component</button>
            </form>
          )}
          <p className="mt-3 text-xs text-stone-500">Formulas use input keys, numbers, + − × ÷, parentheses, ceil, floor, round, min, max. Volume from area and depth in inches: <span className="font-mono">area * depth / 324</span> = cu yd.</p>
        </Card>
        <div className="space-y-4">
          <Card title="Inputs">
            <table className="tbl"><tbody>{a.inputs.map((i) => <tr key={i.id}><td className="font-mono text-xs">{i.key}</td><td>{i.label}</td><td>{i.unit}</td><td className="num">{fmtQty(Number(i.defaultValue))}</td></tr>)}</tbody></table>
            {canEdit && (
              <form action={addAssemblyInputAction} className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <input type="hidden" name="assemblyId" value={a.id} />
                <input className="inp" name="key" placeholder="key (e.g. depth)" required />
                <input className="inp" name="label" placeholder="Label" />
                <input className="inp" name="unit" placeholder="unit" />
                <input className="inp" name="defaultValue" placeholder="default" defaultValue={0} />
                <button className="btn-ghost col-span-2">Add input</button>
              </form>
            )}
          </Card>
          <Card title="Buy list for these inputs">
            <table className="tbl"><tbody>
              {buy.map((r) => <tr key={r.itemId}><td>{r.itemName}</td><td className="num font-medium">{r.purchaseQuantity != null ? `${fmtQty(r.purchaseQuantity)} ${r.purchaseUnit}` : <span className="text-red-700">{r.problem}</span>}</td></tr>)}
            </tbody></table>
          </Card>
        </div>
      </div>
    </div>
  );
}
