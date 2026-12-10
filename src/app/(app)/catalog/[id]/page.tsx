import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canEditCatalog, canSeeCost } from "@/lib/permissions";
import { conversionEdges, currentVendorPrices, costPerEstUnit } from "@/lib/services";
import { convert, UNIVERSAL_CONVERSIONS } from "@/lib/units";
import { fmtMoney, fmtQty } from "@/lib/money";
import { Card, PageHeader, Badge, ErrorBanner } from "@/components/ui";
import { ItemForm } from "../ItemForm";
import { addVendorPriceAction, addConversionAction, deleteConversionAction, applyVendorCostAction } from "../../../actions";

export default async function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  if (!canSeeCost(actor)) redirect("/jobs");
  const { id } = await params;
  const { error } = await searchParams;
  const item = await prisma.catalogItem.findFirst({ where: { id, orgId: user.orgId }, include: { conversions: true, vendorPrices: { include: { vendor: true }, orderBy: { effectiveAt: "desc" } }, components: { include: { assembly: true } } } });
  if (!item) notFound();
  const [vendors, units, edgesDb, current] = await Promise.all([
    prisma.vendor.findMany({ where: { orgId: user.orgId }, orderBy: { name: "asc" } }), prisma.unitOfMeasure.findMany({ orderBy: { code: "asc" } }), conversionEdges(prisma), currentVendorPrices(prisma, item.id),
  ]);
  const edges = [...UNIVERSAL_CONVERSIONS, ...edgesDb];
  const canEdit = canEditCatalog(actor);
  const probe = convert(1, item.estUnit, item.purchaseUnit, edges, item.id);
  return (
    <div>
      <PageHeader title={item.name} subtitle={<>{item.sku} · {item.category} · <Badge>{item.type.toLowerCase()}</Badge></>} crumbs={[{ href: "/catalog", label: "Catalog" }]} />
      <ErrorBanner error={error} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Item">{canEdit ? <ItemForm item={item} vendors={vendors} units={units} /> : <div className="text-sm">{fmtMoney(item.unitCostCents)} / {item.estUnit}</div>}</Card>
        <div className="space-y-4">
          <Card title="Unit conversions">
            <p className="mb-2 text-sm">
              1 {item.estUnit} = {probe.ok ? <b>{fmtQty(probe.value, 4)} {item.purchaseUnit}</b> : <span className="text-red-700">no path to {item.purchaseUnit}</span>}
              {probe.ok && probe.path.length > 2 && <span className="text-xs text-stone-500"> (via {probe.path.join(" → ")})</span>}
            </p>
            <table className="tbl"><tbody>
              {item.conversions.map((c) => (
                <tr key={c.id}><td>1 {c.fromUnit} = {fmtQty(Number(c.factor), 4)} {c.toUnit}</td><td className="text-xs text-stone-500">{c.note}</td>
                  <td className="num">{canEdit && <form action={deleteConversionAction}><input type="hidden" name="id" value={c.id} /><button className="btn-danger">remove</button></form>}</td></tr>
              ))}
              {item.conversions.length === 0 && <tr><td className="text-stone-500">Only universal conversions apply.</td></tr>}
            </tbody></table>
            {canEdit && (
              <form action={addConversionAction} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
                <input type="hidden" name="itemId" value={item.id} />
                <span>1</span><select className="inp" name="fromUnit" defaultValue={item.purchaseUnit}>{units.map((u) => <option key={u.code}>{u.code}</option>)}</select>
                <span>=</span><input className="inp w-20" name="factor" required placeholder="1.4" />
                <select className="inp" name="toUnit" defaultValue={item.estUnit}>{units.map((u) => <option key={u.code}>{u.code}</option>)}</select>
                <input className="inp w-40" name="note" placeholder="note (e.g. supplier spec)" />
                <button className="btn-ghost">Add</button>
              </form>
            )}
          </Card>
          <Card title="Vendor pricing">
            <table className="tbl">
              <thead><tr><th>Vendor</th><th className="num">Current price</th><th className="num">= per {item.estUnit}</th><th></th></tr></thead>
              <tbody>
                {current.map((p) => {
                  const per = costPerEstUnit(p.costCents, p.unit, item.estUnit, edges, item.id);
                  return (
                    <tr key={p.id}>
                      <td>{p.vendor.name} {p.vendorId === item.preferredVendorId && <Badge tone="green">preferred</Badge>}</td>
                      <td className="num">{fmtMoney(p.costCents)} / {p.unit}</td>
                      <td className="num">{fmtMoney(per)}</td>
                      <td className="num">{canEdit && per != null && per !== item.unitCostCents && <form action={applyVendorCostAction}><input type="hidden" name="itemId" value={item.id} /><input type="hidden" name="cents" value={per} /><button className="text-xs underline">use as item cost</button></form>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <details className="mt-2 text-sm"><summary className="cursor-pointer text-stone-600">Price history ({item.vendorPrices.length})</summary>
              <table className="tbl mt-2"><tbody>{item.vendorPrices.map((p) => <tr key={p.id}><td>{p.effectiveAt.toLocaleDateString()}</td><td>{p.vendor.name}</td><td className="num">{fmtMoney(p.costCents)} / {p.unit}</td></tr>)}</tbody></table>
            </details>
            {canEdit && (
              <form action={addVendorPriceAction} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
                <input type="hidden" name="itemId" value={item.id} />
                <select className="inp" name="vendorId" required>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
                <input className="inp w-24" name="cost" placeholder="$ price" required />
                <span>per</span><select className="inp" name="unit" defaultValue={item.purchaseUnit}>{units.map((u) => <option key={u.code}>{u.code}</option>)}</select>
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="makePreferred" /> preferred</label>
                <button className="btn-ghost">Record price</button>
              </form>
            )}
          </Card>
          <Card title="Used in assemblies">
            <ul className="text-sm">{item.components.map((c) => <li key={c.id}>{c.assembly.name} <span className="font-mono text-xs text-stone-500">{c.qtyFormula}</span></li>)}{item.components.length === 0 && <li className="text-stone-500">None</li>}</ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
