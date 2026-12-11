"use client";
import { useState } from "react";

type I = { id: string; name: string; category: string; estUnit: string; sku: string | null };

export function ItemPicker({ items, sectionId, action, hiddenName = "sectionId" }: { items: I[]; sectionId: string; action: (f: FormData) => void; hiddenName?: string }) {
  const [q, setQ] = useState("");
  const [id, setId] = useState("");
  const shown = q ? items.filter((i) => `${i.name} ${i.sku} ${i.category}`.toLowerCase().includes(q.toLowerCase())) : items;
  const it = items.find((x) => x.id === id);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name={hiddenName} value={sectionId} />
      <div><label className="lbl">Add catalog item</label><input className="inp w-36" placeholder="filter…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div>
        <select className="inp max-w-xs" name="itemId" value={id} onChange={(e) => setId(e.target.value)} required>
          <option value="">Choose item ({shown.length})</option>
          {shown.map((x) => <option key={x.id} value={x.id}>{x.category}: {x.name}</option>)}
        </select>
      </div>
      <div><label className="lbl">Qty{it ? ` (${it.estUnit})` : ""}</label><input className="inp w-20" name="quantity" defaultValue={1} inputMode="decimal" /></div>
      <button className="btn-ghost">Add</button>
    </form>
  );
}
