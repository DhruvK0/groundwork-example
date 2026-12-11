"use client";
import { useState } from "react";

type A = { id: string; name: string; category: string; inputs: { key: string; label: string; unit: string | null; defaultValue: number }[] };

export function AssemblyPicker({ assemblies, sectionId, action, hiddenName = "sectionId", extra, label = "Add assembly" }: { assemblies: A[]; sectionId: string; action: (f: FormData) => void; hiddenName?: string; extra?: React.ReactNode; label?: string }) {
  const [id, setId] = useState("");
  const a = assemblies.find((x) => x.id === id);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name={hiddenName} value={sectionId} />
      {extra}
      <div>
        <label className="lbl">{label}</label>
        <select className="inp" name="assemblyId" value={id} onChange={(e) => setId(e.target.value)} required>
          <option value="">Choose…</option>
          {assemblies.map((x) => <option key={x.id} value={x.id}>{x.category}: {x.name}</option>)}
        </select>
      </div>
      {a?.inputs.map((i) => (
        <div key={i.key}>
          <label className="lbl">{i.label}{i.unit ? ` (${i.unit})` : ""}</label>
          <input className="inp w-24" name={`in_${i.key}`} defaultValue={i.defaultValue} inputMode="decimal" key={`${a.id}-${i.key}`} />
        </div>
      ))}
      {a && <button className="btn">Add</button>}
    </form>
  );
}
