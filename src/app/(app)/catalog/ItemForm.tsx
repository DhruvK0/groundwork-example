import { saveItemAction } from "../../actions";

type V = { id: string; name: string };
type U = { code: string; name: string };
type Item = { id: string; name: string; sku: string | null; type: string; category: string; estUnit: string; purchaseUnit: string; purchaseIncrement: unknown; unitCostCents: number; markupBps: number; preferredVendorId: string | null; notes: string | null };

export function ItemForm({ item, vendors, units }: { item?: Item; vendors: V[]; units: U[] }) {
  return (
    <form action={saveItemAction} className="grid grid-cols-2 gap-3">
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="col-span-2"><label className="lbl">Name</label><input className="inp w-full" name="name" required defaultValue={item?.name} /></div>
      <div><label className="lbl">SKU</label><input className="inp w-full" name="sku" defaultValue={item?.sku ?? ""} /></div>
      <div><label className="lbl">Type</label><select className="inp w-full" name="type" defaultValue={item?.type ?? "MATERIAL"}>{["MATERIAL", "LABOR", "EQUIPMENT", "SUB", "OTHER"].map((t) => <option key={t}>{t}</option>)}</select></div>
      <div><label className="lbl">Category</label><input className="inp w-full" name="category" required defaultValue={item?.category} /></div>
      <div><label className="lbl">Preferred vendor</label><select className="inp w-full" name="preferredVendorId" defaultValue={item?.preferredVendorId ?? ""}><option value="">None</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
      <div><label className="lbl">Estimating unit</label><select className="inp w-full" name="estUnit" defaultValue={item?.estUnit ?? "ea"}>{units.map((u) => <option key={u.code} value={u.code}>{u.code} — {u.name}</option>)}</select></div>
      <div><label className="lbl">Purchasing unit</label><select className="inp w-full" name="purchaseUnit" defaultValue={item?.purchaseUnit ?? "ea"}>{units.map((u) => <option key={u.code} value={u.code}>{u.code} — {u.name}</option>)}</select></div>
      <div><label className="lbl">Purchase increment</label><input className="inp w-full" name="purchaseIncrement" defaultValue={item ? Number(item.purchaseIncrement) : 1} /></div>
      <div><label className="lbl">Cost per estimating unit ($)</label><input className="inp w-full" name="unitCost" required defaultValue={item ? (item.unitCostCents / 100).toFixed(2) : ""} /></div>
      <div><label className="lbl">Default markup (%)</label><input className="inp w-full" name="markup" required defaultValue={item ? item.markupBps / 100 : 35} /></div>
      <div className="col-span-2"><label className="lbl">Notes</label><input className="inp w-full" name="notes" defaultValue={item?.notes ?? ""} /></div>
      <div className="col-span-2"><button className="btn">Save item</button> <span className="text-xs text-stone-500">Labor: use the burdened hourly rate (wage + taxes, insurance, benefits).</span></div>
    </form>
  );
}
