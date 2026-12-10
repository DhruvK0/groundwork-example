import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost, canViewJob, canEditEstimate, hasJobScope } from "@/lib/permissions";
import { loadEstimate, estimatePurchaseList } from "@/lib/services";
import { selectionTotal, type Totals } from "@/lib/estimate-math";
import { fmtMoney, fmtPct, fmtQty } from "@/lib/money";
import { Card, PageHeader, Badge, Stat, Empty, ErrorBanner } from "@/components/ui";
import { AssemblyPicker } from "@/components/AssemblyPicker";
import { ItemPicker } from "@/components/ItemPicker";
import {
  addSectionAction, updateSectionAction, deleteSectionAction, addOptionAction, deleteOptionAction, addAssemblyToSectionAction, addItemToSectionAction,
  addMiscLineAction, updateLineAction, updateInputsAction, deleteLineAction, lockEstimateAction, duplicateEstimateAction, setSectionMarkupAction,
} from "../../../../../actions";

const pct = (bps: number) => String(bps / 100);
const dollars = (c: number) => (c / 100).toFixed(2);

export default async function EstimatePage({ params, searchParams }: { params: Promise<{ id: string; eid: string }>; searchParams: Promise<{ error?: string; tab?: string; opt?: string | string[] }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id, eid } = await params;
  const sp = await searchParams;
  const exists = await prisma.estimate.findFirst({ where: { id: eid, jobId: id, job: { orgId: user.orgId } } });
  if (!exists || !canViewJob(actor, id)) notFound();
  if (user.role === "GUEST" && !hasJobScope(actor, id, "VIEW_SCOPE")) notFound();
  const { est, totals } = await loadEstimate(prisma, eid);
  const showCost = canSeeCost(actor);
  const editable = est.status === "DRAFT" && canEditEstimate(actor);
  const target = est.job.org.targetMarginBps;
  const low = (t: Totals) => t.marginBps != null && t.priceCents > 0 && t.marginBps < target;
  const tab = sp.tab === "purchase" && showCost ? "purchase" : "build";
  const chosen = ([] as string[]).concat(sp.opt ?? []);

  const base = `/jobs/${id}/estimates/${eid}`;
  const header = (
    <PageHeader
      crumbs={[{ href: "/jobs", label: "Jobs" }, { href: `/jobs/${id}`, label: `#${est.job.number} ${est.job.name}` }]}
      title={<span className="flex items-center gap-2">{est.name} <Badge tone={est.status === "LOCKED" ? "amber" : "stone"}>{est.status.toLowerCase()}</Badge>{est.isPrimary && <Badge tone="green">primary</Badge>}</span>}
      subtitle={`${est.job.client.name} · ${est.job.property.street}, ${est.job.property.city}`}
      actions={canEditEstimate(actor) && (
        <>
          {est.status === "DRAFT" && <form action={lockEstimateAction}><input type="hidden" name="estimateId" value={est.id} /><button className="btn-ghost" title="Locks this version (used when a proposal is sent)">Lock</button></form>}
          <form action={duplicateEstimateAction}><input type="hidden" name="estimateId" value={est.id} /><button className="btn-ghost">Duplicate as new version</button></form>
        </>
      )}
    />
  );

  if (!showCost) {
    // Scope-only view for crew and guests: what is being built, no money.
    return (
      <div>
        {header}
        <p className="mb-4 text-sm text-stone-600">Scope view. Pricing and cost are hidden for your role.</p>
        <div className="space-y-4">
          {est.sections.map((s) => (
            <Card key={s.id} title={<>{s.name}{s.option && <span className="ml-2 text-xs text-stone-500">option: {s.option.name}</span>}</>}>
              {s.scopeNote && <p className="mb-2 text-sm">{s.scopeNote}</p>}
              <ul className="list-disc pl-5 text-sm">
                {s.lines.filter((l) => !l.parentLineId).map((l) => (
                  <li key={l.id}>{l.description} — {fmtQty(Number(l.quantity))} {l.unit}
                    {l.assemblyId && <ul className="list-[circle] pl-5 text-stone-600">{s.lines.filter((c) => c.parentLineId === l.id && c.type === "MATERIAL").map((c) => <li key={c.id}>{c.description}: {fmtQty(Number(c.quantity))} {c.unit}</li>)}</ul>}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const assemblies = editable ? await prisma.assembly.findMany({ where: { orgId: user.orgId }, include: { inputs: { orderBy: { sort: "asc" } } }, orderBy: [{ category: "asc" }, { name: "asc" }] }) : [];
  const items = editable ? await prisma.catalogItem.findMany({ where: { orgId: user.orgId, active: true }, orderBy: [{ category: "asc" }, { name: "asc" }] }) : [];
  const asmProps = assemblies.map((a) => ({ id: a.id, name: a.name, category: a.category, inputs: a.inputs.map((i) => ({ key: i.key, label: i.label, unit: i.unit, defaultValue: Number(i.defaultValue) })) }));
  const itemProps = items.map((i) => ({ id: i.id, name: i.name, category: i.category, estUnit: i.estUnit, sku: i.sku }));

  const tabs = (
    <div className="mb-4 flex gap-1 border-b border-stone-200 text-sm">
      {[["build", "Estimate"], ["purchase", "Purchase list"]].map(([k, l]) => (
        <Link key={k} href={`${base}?tab=${k}`} className={`-mb-px border-b-2 px-3 py-1.5 ${tab === k ? "border-moss-600 font-medium text-moss-900" : "border-transparent text-stone-500"}`}>{l}</Link>
      ))}
    </div>
  );

  if (tab === "purchase") {
    const rows = await estimatePurchaseList(prisma, eid, { includeOptionIds: chosen });
    const vendors = [...new Set(rows.map((r) => r.vendorName))];
    return (
      <div>
        {header}{tabs}
        <ErrorBanner error={sp.error} />
        {est.options.length > 0 && (
          <form className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <input type="hidden" name="tab" value="purchase" />
            <span className="text-stone-600">Include options:</span>
            {est.options.map((o) => <label key={o.id} className="flex items-center gap-1"><input type="checkbox" name="opt" value={o.id} defaultChecked={chosen.includes(o.id)} />{o.name}</label>)}
            <button className="btn-ghost">Update</button>
          </form>
        )}
        <p className="mb-3 text-sm text-stone-600">Materials only, aggregated per item, converted to purchasing units with waste/compaction and rounded up to the purchase increment.</p>
        {vendors.map((v) => {
          const vr = rows.filter((r) => r.vendorName === v);
          return (
            <Card key={v} title={v} className="mb-4" actions={<span className="text-sm font-medium">{fmtMoney(vr.reduce((a, r) => a + (r.costCents ?? 0), 0))}</span>}>
              <table className="tbl">
                <thead><tr><th>Item</th><th className="num">Estimated</th><th className="num">With waste</th><th className="num">Converted</th><th className="num">Order</th><th className="num">Cost</th></tr></thead>
                <tbody>
                  {vr.map((r) => (
                    <tr key={r.itemId + r.estUnit}>
                      <td>{r.itemName}{r.problem && <div className="text-xs text-red-700">{r.problem}</div>}</td>
                      <td className="num">{fmtQty(r.estQuantity)} {r.estUnit}</td>
                      <td className="num">{fmtQty(r.withWaste)} {r.estUnit}</td>
                      <td className="num text-stone-500">{r.exact != null ? `${fmtQty(r.exact, 3)} ${r.purchaseUnit}` : "—"}</td>
                      <td className="num font-semibold">{r.purchaseQuantity != null ? `${fmtQty(r.purchaseQuantity)} ${r.purchaseUnit}` : "—"}</td>
                      <td className="num">{fmtMoney(r.costCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          );
        })}
        {rows.length === 0 && <Empty>No material lines yet.</Empty>}
      </div>
    );
  }

  const byGroup = new Map<string, typeof est.options>();
  for (const o of est.options.filter((o) => o.kind === "ALTERNATE")) {
    const g = o.groupKey ?? o.id;
    byGroup.set(g, [...(byGroup.get(g) ?? []), o]);
  }
  const sel = selectionTotal(totals.base, totals.optionTotals, chosen);

  return (
    <div>
      {header}{tabs}
      <ErrorBanner error={sp.error} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Base cost" value={fmtMoney(totals.base.costCents)} />
        <Stat label="Base price" value={fmtMoney(totals.base.priceCents)} />
        <Stat label="Gross profit" value={fmtMoney(totals.base.profitCents)} />
        <Stat label="Margin" value={fmtPct(totals.base.marginBps)} sub={`Target ${fmtPct(target)}${low(totals.base) ? " · below target" : ""}`} warn={low(totals.base)} />
      </div>

      <Card title="Options & alternates" className="mb-4">
        {est.options.length === 0 ? <p className="text-sm text-stone-500">No options. Add good/better/best alternates or optional add-ons, then assign sections to them.</p> : (
          <form>
            <table className="tbl">
              <thead><tr><th></th><th>Option</th><th>Kind</th><th className="num">Cost</th><th className="num">Price</th><th className="num">Margin</th><th></th></tr></thead>
              <tbody>
                {est.options.map((o) => {
                  const t = totals.optionTotals.get(o.id)!;
                  return (
                    <tr key={o.id}>
                      <td><input type="checkbox" name="opt" value={o.id} defaultChecked={chosen.includes(o.id)} /></td>
                      <td>{o.name}</td>
                      <td className="text-stone-500">{o.kind === "ALTERNATE" ? `alternate${o.groupKey ? ` (${o.groupKey})` : ""}` : "add-on"}</td>
                      <td className="num">{fmtMoney(t.costCents)}</td>
                      <td className="num">+{fmtMoney(t.priceCents)}</td>
                      <td className={`num ${low(t) ? "text-red-700" : ""}`}>{fmtPct(t.marginBps)}</td>
                      <td className="num">{editable && <button formAction={deleteOptionAction} name="optionId" value={o.id} className="btn-danger">remove</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <button className="btn-ghost">Price selection</button>
              {chosen.length > 0 && <span>Base + {chosen.length} selected: <b>{fmtMoney(sel.priceCents)}</b> at <span className={low(sel) ? "text-red-700" : ""}>{fmtPct(sel.marginBps)}</span> margin</span>}
              {[...byGroup.entries()].filter(([, os]) => os.filter((o) => chosen.includes(o.id)).length > 1).map(([g]) => <span key={g} className="text-red-700">Pick only one alternate in group “{g}”.</span>)}
            </div>
            <p className="mt-2 text-xs text-stone-500">Alternates in a group replace the base sections they describe; pick one. Remember to price the base scope the alternate replaces as its own option if it should be removed.</p>
          </form>
        )}
        {editable && (
          <form action={addOptionAction} className="mt-3 flex flex-wrap items-end gap-2 border-t border-stone-100 pt-3">
            <input type="hidden" name="estimateId" value={est.id} />
            <div><label className="lbl">New option</label><input className="inp w-64" name="name" required placeholder="Upgrade: porcelain pavers" /></div>
            <div><label className="lbl">Kind</label><select className="inp" name="kind"><option value="ADD_ON">Add-on</option><option value="ALTERNATE">Alternate</option></select></div>
            <div><label className="lbl">Group (alternates)</label><input className="inp w-28" name="groupKey" placeholder="patio" /></div>
            <button className="btn-ghost">Add option</button>
          </form>
        )}
      </Card>

      <div className="space-y-4">
        {est.sections.map((s) => {
          const st = totals.sectionTotals.get(s.id)!;
          const top = s.lines.filter((l) => !l.parentLineId);
          return (
            <Card key={s.id}
              title={<span>{s.name}{s.option && <span className="ml-2"><Badge tone="amber">option: {s.option.name}</Badge></span>}</span>}
              actions={<span className="text-sm"><span className="text-stone-500">{fmtMoney(st.costCents)} cost ·</span> <b>{fmtMoney(st.priceCents)}</b> · <span className={low(st) ? "font-medium text-red-700" : ""}>{fmtPct(st.marginBps)}</span></span>}>
              {top.length === 0 ? <Empty>Empty section.</Empty> : (
                <table className="tbl">
                  <thead><tr><th>Line</th><th className="num">Qty</th><th>Unit</th><th className="num">Waste %</th><th className="num">Unit cost</th><th className="num">Markup %</th><th className="num">Cost</th><th className="num">Price</th><th className="num">Margin</th><th></th></tr></thead>
                  <tbody>
                    {top.map((l) => {
                      const lt = totals.lineTotals.get(l.id)!;
                      const kids = s.lines.filter((c) => c.parentLineId === l.id);
                      if (l.assemblyId) {
                        const inputs = (l.inputs ?? {}) as Record<string, number>;
                        return [
                          <tr key={l.id} className="bg-moss-50/60">
                            <td colSpan={6}>
                              <div className="font-medium">{l.description} <span className="text-xs font-normal text-stone-500">assembly</span></div>
                              <form action={updateInputsAction} className="mt-1 flex flex-wrap items-end gap-2">
                                <input type="hidden" name="lineId" value={l.id} />
                                {l.assembly?.inputs.map((i) => (
                                  <label key={i.key} className="text-xs text-stone-600">{i.label}{i.unit ? ` (${i.unit})` : ""}<br />
                                    <input className="inp w-20" name={`in_${i.key}`} defaultValue={inputs[i.key] ?? Number(i.defaultValue)} disabled={!editable} inputMode="decimal" />
                                  </label>
                                ))}
                                {editable && <button className="btn-ghost" title="Regenerates the component lines below">Recalculate</button>}
                              </form>
                            </td>
                            <td className="num">{fmtMoney(lt.costCents)}</td>
                            <td className="num font-medium">{fmtMoney(lt.priceCents)}</td>
                            <td className={`num ${low(lt) ? "text-red-700" : ""}`}>{fmtPct(lt.marginBps)}</td>
                            <td className="num">{editable && <form action={deleteLineAction}><input type="hidden" name="lineId" value={l.id} /><button className="btn-danger">×</button></form>}</td>
                          </tr>,
                          ...kids.map((c) => <LineRow key={c.id} l={c} t={totals.lineTotals.get(c.id)!} editable={editable} low={low} child />),
                        ];
                      }
                      return <LineRow key={l.id} l={l} t={lt} editable={editable} low={low} />;
                    })}
                  </tbody>
                </table>
              )}
              {editable && (
                <div className="mt-4 space-y-3 border-t border-stone-100 pt-3">
                  <AssemblyPicker assemblies={asmProps} sectionId={s.id} action={addAssemblyToSectionAction} />
                  <ItemPicker items={itemProps} sectionId={s.id} action={addItemToSectionAction} />
                  <form action={addMiscLineAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="sectionId" value={s.id} />
                    <div><label className="lbl">Misc. line</label><input className="inp w-56" name="description" placeholder="Remove old deck" required /></div>
                    <div><label className="lbl">Type</label><select className="inp" name="type">{["OTHER", "LABOR", "MATERIAL", "EQUIPMENT", "SUB"].map((t) => <option key={t}>{t}</option>)}</select></div>
                    <div><label className="lbl">Qty</label><input className="inp w-16" name="quantity" defaultValue={1} /></div>
                    <div><label className="lbl">Unit</label><input className="inp w-16" name="unit" defaultValue="ls" /></div>
                    <div><label className="lbl">Unit cost $</label><input className="inp w-24" name="unitCost" defaultValue="0" /></div>
                    <div><label className="lbl">Markup %</label><input className="inp w-16" name="markup" defaultValue="35" /></div>
                    <button className="btn-ghost">Add line</button>
                  </form>
                  <div className="flex flex-wrap items-end gap-4">
                    <form action={setSectionMarkupAction} className="flex items-end gap-2">
                      <input type="hidden" name="sectionId" value={s.id} />
                      <div><label className="lbl">Set markup on</label><select className="inp" name="type"><option value="">all lines</option>{["MATERIAL", "LABOR", "EQUIPMENT", "SUB", "OTHER"].map((t) => <option key={t} value={t}>{t.toLowerCase()} lines</option>)}</select></div>
                      <div><label className="lbl">to %</label><input className="inp w-16" name="markup" required /></div>
                      <button className="btn-ghost">Apply</button>
                    </form>
                    <form action={updateSectionAction} className="flex items-end gap-2">
                      <input type="hidden" name="sectionId" value={s.id} />
                      <div><label className="lbl">Section name</label><input className="inp w-40" name="name" defaultValue={s.name} /></div>
                      <div><label className="lbl">Belongs to</label><select className="inp" name="optionId" defaultValue={s.optionId ?? ""}><option value="">Base scope</option>{est.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
                      <button className="btn-ghost">Save</button>
                    </form>
                    <form action={deleteSectionAction}><input type="hidden" name="sectionId" value={s.id} /><button className="btn-danger">delete section</button></form>
                  </div>
                </div>
              )}
            </Card>
          );
        })}
      </div>
      {editable && (
        <form action={addSectionAction} className="mt-4 flex items-end gap-2">
          <input type="hidden" name="estimateId" value={est.id} />
          <div><label className="lbl">New section / area</label><input className="inp w-56" name="name" placeholder="Side yard" /></div>
          <button className="btn-ghost">Add section</button>
        </form>
      )}
    </div>
  );
}

type L = { id: string; description: string; quantity: unknown; unit: string; wasteBps: number; unitCostCents: number; markupBps: number; type: string; item: { sku: string | null } | null };
function LineRow({ l, t, editable, low, child }: { l: L; t: Totals; editable: boolean; low: (t: Totals) => boolean; child?: boolean }) {
  const fid = `line-${l.id}`;
  return (
    <tr>
      <td className={child ? "pl-6" : ""}>
        <form id={fid} action={updateLineAction}><input type="hidden" name="lineId" value={l.id} /><input type="hidden" name="description" value={l.description} /></form>
        <span className={child ? "text-stone-700" : "font-medium"}>{l.description}</span> <span className="text-[10px] uppercase text-stone-400">{l.type.toLowerCase()}</span>
      </td>
      {editable ? (
        <>
          <td className="num"><input form={fid} className="inp w-20 text-right" name="quantity" defaultValue={Number(l.quantity)} /></td>
          <td className="text-stone-500">{l.unit}</td>
          <td className="num"><input form={fid} className="inp w-14 text-right" name="waste" defaultValue={pct(l.wasteBps)} /></td>
          <td className="num"><input form={fid} className="inp w-20 text-right" name="unitCost" defaultValue={dollars(l.unitCostCents)} /></td>
          <td className="num"><input form={fid} className="inp w-14 text-right" name="markup" defaultValue={pct(l.markupBps)} /></td>
        </>
      ) : (
        <>
          <td className="num">{fmtQty(Number(l.quantity))}</td><td className="text-stone-500">{l.unit}</td>
          <td className="num">{pct(l.wasteBps)}</td><td className="num">{fmtMoney(l.unitCostCents)}</td><td className="num">{pct(l.markupBps)}</td>
        </>
      )}
      <td className="num">{fmtMoney(t.costCents)}</td>
      <td className="num">{fmtMoney(t.priceCents)}</td>
      <td className={`num ${low(t) ? "text-red-700" : ""}`}>{fmtPct(t.marginBps)}</td>
      <td className="num whitespace-nowrap">{editable && <><button form={fid} className="text-xs underline">save</button> <form action={deleteLineAction} className="inline"><input type="hidden" name="lineId" value={l.id} /><button className="btn-danger">×</button></form></>}</td>
    </tr>
  );
}
