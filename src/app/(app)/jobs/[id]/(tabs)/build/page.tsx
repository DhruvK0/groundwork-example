import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost, hasJobScope } from "@/lib/permissions";
import { Card, Badge, Empty, ErrorBanner } from "@/components/ui";
import { fmtMoney, fmtQty } from "@/lib/money";
import { contractPurchaseList } from "@/lib/contract";
import { scheduleBlockAction, deleteBlockAction, setTaskStatusAction, dailyLogAction, createPOsAction, setPOStatusAction, receiptAction, clockInAction, clockOutAction } from "../../../../../act/build";

const d = (x: Date | null | undefined) => (x ? x.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—");
const hrs = (a: Date, b: Date | null) => (b ? (+b - +a) / 3600000 : 0);

export default async function BuildTab({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id } = await params;
  const { error } = await searchParams;
  const guest = user.role === "GUEST";
  if (guest && !hasJobScope(actor, id, "VIEW_SCHEDULE")) return <Empty>You don&apos;t have access to the schedule for this job.</Empty>;
  const cost = canSeeCost(actor);
  const pm = ["OWNER", "PM", "OFFICE"].includes(user.role);
  const job = await prisma.job.findFirstOrThrow({
    where: { id, orgId: user.orgId },
    include: {
      tasks: { orderBy: { sort: "asc" }, include: { timeEntries: true, changeOrder: true } },
      scheduleBlocks: { orderBy: { startDate: "asc" }, include: { crew: true, task: true } },
      dailyLogs: { orderBy: { date: "desc" }, include: { author: true, crew: true, photos: true } },
      timeEntries: { orderBy: { clockIn: "desc" }, include: { user: true, task: true }, take: 40 },
      purchaseOrders: { orderBy: { number: "asc" }, include: { vendor: true, lines: true } },
      materialReceipts: { orderBy: { receivedAt: "desc" }, include: { vendor: true } },
      contractBaseline: true,
    },
  });
  const crews = await prisma.crew.findMany({ where: { orgId: user.orgId }, orderBy: { name: "asc" } });
  const vendors = cost ? await prisma.vendor.findMany({ where: { orgId: user.orgId }, orderBy: { name: "asc" } }) : [];
  const purchase = cost && job.contractBaseline ? await contractPurchaseList(prisma, id) : [];
  const open = await prisma.timeEntry.findFirst({ where: { userId: user.id, clockOut: null }, include: { job: true } });
  const back = `/jobs/${id}/build`;
  const today = new Date().toISOString().slice(0, 10);

  if (!job.contractBaseline) return <Empty>Build tools open once the proposal is signed. Tasks, schedule and purchasing come from the signed contract.</Empty>;

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Tasks" actions={<span className="text-xs text-stone-500">from signed scope and approved change orders</span>}>
          <table className="tbl">
            <thead><tr><th>Task</th><th className="num">Est. h</th><th className="num">Actual h</th><th>Status</th></tr></thead>
            <tbody>
              {job.tasks.map((t) => {
                const act = t.timeEntries.reduce((a, e) => a + hrs(e.clockIn, e.clockOut), 0);
                const over = act > Number(t.estimatedHours) && Number(t.estimatedHours) > 0;
                return (
                  <tr key={t.id}>
                    <td>{t.title}{t.changeOrder && <span className="ml-1"><Badge tone="amber">CO #{t.changeOrder.number}</Badge></span>}</td>
                    <td className="num">{fmtQty(Number(t.estimatedHours), 1)}</td>
                    <td className={`num ${over ? "font-medium text-red-700" : ""}`}>{fmtQty(act, 1)}</td>
                    <td>
                      {guest ? t.status : (
                        <form action={setTaskStatusAction} className="flex gap-1">
                          <input type="hidden" name="id" value={t.id} />
                          <select className="inp py-0.5 text-xs" name="status" defaultValue={t.status}>{["TODO", "IN_PROGRESS", "DONE"].map((x) => <option key={x}>{x}</option>)}</select>
                          <button className="text-xs underline">set</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card title="Schedule">
          {job.scheduleBlocks.length === 0 && <p className="mb-2 text-sm text-stone-500">Not on the schedule yet.</p>}
          <ul className="mb-3 space-y-1 text-sm">
            {job.scheduleBlocks.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2">
                <span><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: b.crew.color }} />{b.crew.name}: {d(b.startDate)} – {d(b.endDate)}{b.task ? ` · ${b.task.title}` : ""}{b.note ? ` · ${b.note}` : ""}</span>
                {pm && <form action={deleteBlockAction}><input type="hidden" name="id" value={b.id} /><button className="text-xs text-stone-500 underline">remove</button></form>}
              </li>
            ))}
          </ul>
          {pm && (
            <form action={scheduleBlockAction} className="flex flex-wrap gap-2 text-sm">
              <input type="hidden" name="jobId" value={id} /><input type="hidden" name="back" value={back} />
              <select className="inp" name="crewId" required>{crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <input className="inp" type="date" name="startDate" required defaultValue={today} />
              <input className="inp" type="date" name="endDate" />
              <select className="inp" name="taskId"><option value="">Whole job</option>{job.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
              <button className="btn-ghost">Add to schedule</button>
            </form>
          )}
          <p className="mt-2 text-xs text-stone-500">Drag blocks between crews and days on the <a className="underline" href="/schedule">schedule board</a>.</p>
        </Card>
      </div>

      {!guest && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Daily logs">
            <form action={dailyLogAction} className="mb-4 space-y-2 text-sm" encType="multipart/form-data">
              <input type="hidden" name="jobId" value={id} />
              <div className="flex flex-wrap gap-2">
                <input className="inp" type="date" name="date" defaultValue={today} />
                <input className="inp" name="weather" placeholder="Weather" />
                <input className="inp w-24" name="crewSize" placeholder="Crew size" inputMode="numeric" />
              </div>
              <textarea className="inp w-full" name="notes" rows={2} placeholder="What got done, issues, visitors" required />
              <input className="inp w-full" name="materialsUsed" placeholder="Materials used (optional)" />
              <div className="flex items-center gap-2"><input type="file" name="photos" accept="image/*" multiple className="text-xs" /><button className="btn-ghost">Save log</button></div>
            </form>
            <ul className="space-y-3 text-sm">
              {job.dailyLogs.map((l) => (
                <li key={l.id} className="border-t border-stone-100 pt-2">
                  <div className="text-xs text-stone-500">{d(l.date)} · {l.author.name}{l.crew ? ` · ${l.crew.name}` : ""}{l.weather ? ` · ${l.weather}` : ""}{l.crewSize ? ` · ${l.crewSize} on site` : ""}</div>
                  <div>{l.notes}</div>
                  {l.materialsUsed && <div className="text-xs text-stone-600">Materials: {l.materialsUsed}</div>}
                  {l.photos.length > 0 && <div className="mt-1 flex gap-1">{l.photos.map((p) => <a key={p.id} href={`/api/files/${p.id}`}><img src={`/api/files/${p.id}`} alt={p.filename} className="h-14 w-14 rounded object-cover" /></a>)}</div>}
                </li>
              ))}
              {job.dailyLogs.length === 0 && <li className="text-stone-500">No logs yet.</li>}
            </ul>
          </Card>

          <Card title="Time" actions={open ? <form action={clockOutAction}><input type="hidden" name="back" value={back} /><button className="btn">Clock out of #{open.job.number}</button></form> : (
            <form action={clockInAction} className="flex gap-1"><input type="hidden" name="jobId" value={id} /><input type="hidden" name="back" value={back} />
              <select className="inp py-0.5 text-xs" name="taskId"><option value="">No task</option>{job.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
              <button className="btn">Clock in</button></form>
          )}>
            <table className="tbl">
              <thead><tr><th>Who</th><th>Task</th><th>Date</th><th className="num">Hours</th>{cost && <th className="num">Cost</th>}</tr></thead>
              <tbody>
                {job.timeEntries.map((e) => (
                  <tr key={e.id}>
                    <td>{e.user.name}</td><td>{e.task?.title ?? "—"}</td><td>{d(e.clockIn)}</td>
                    <td className="num">{e.clockOut ? fmtQty(hrs(e.clockIn, e.clockOut), 2) : <Badge tone="green">on the clock</Badge>}</td>
                    {cost && <td className="num">{fmtMoney(Math.round(hrs(e.clockIn, e.clockOut) * e.rateCents))}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {job.timeEntries.length === 0 && <p className="text-sm text-stone-500">No time logged.</p>}
          </Card>
        </div>
      )}

      {cost && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Purchase list (contract minus ordered)" actions={pm || user.role === "ESTIMATOR" ? <form action={createPOsAction}><input type="hidden" name="jobId" value={id} /><button className="btn-ghost">Create POs</button></form> : null}>
            <table className="tbl">
              <thead><tr><th>Item</th><th>Vendor</th><th className="num">Need</th><th className="num">Still to order</th></tr></thead>
              <tbody>
                {purchase.map((r) => (
                  <tr key={r.itemId}>
                    <td>{r.itemName}</td><td>{vendors.find((v) => v.id === r.vendorId)?.name ?? <Badge tone="amber">no vendor</Badge>}</td>
                    <td className="num">{r.purchaseQuantity == null ? "?" : `${fmtQty(r.purchaseQuantity)} ${r.purchaseUnit}`}</td>
                    <td className="num">{r.remainingQuantity == null ? "?" : r.remainingQuantity > 0 ? `${fmtQty(r.remainingQuantity)} ${r.purchaseUnit}` : <span className="text-stone-400">ordered</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card title="Purchase orders">
            {job.purchaseOrders.length === 0 && <p className="text-sm text-stone-500">None yet.</p>}
            <ul className="space-y-3 text-sm">
              {job.purchaseOrders.map((po) => {
                const total = po.lines.reduce((a, l) => a + Math.round(Number(l.quantity) * l.unitCostCents), 0);
                return (
                  <li key={po.id} className="rounded border border-stone-100 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">PO #{po.number} · {po.vendor.name}</span>
                      <span className="flex items-center gap-2"><Badge tone={po.status === "RECEIVED" ? "green" : po.status === "ORDERED" ? "amber" : "stone"}>{po.status}</Badge>{fmtMoney(total)}</span>
                    </div>
                    <div className="text-xs text-stone-600">{po.lines.map((l) => `${fmtQty(Number(l.quantity))} ${l.unit} ${l.description}`).join(" · ")}</div>
                    {pm && po.status !== "RECEIVED" && po.status !== "CANCELLED" && (
                      <div className="mt-1 flex flex-wrap gap-2">
                        {po.status === "DRAFT" && <form action={setPOStatusAction}><input type="hidden" name="id" value={po.id} /><input type="hidden" name="status" value="ORDERED" /><button className="btn-ghost text-xs">Mark ordered</button></form>}
                        <form action={setPOStatusAction} className="flex gap-1"><input type="hidden" name="id" value={po.id} /><input type="hidden" name="status" value="RECEIVED" /><input className="inp w-28 text-xs" name="amount" placeholder={`Bill ${(total / 100).toFixed(2)}`} /><button className="btn-ghost text-xs">Receive</button></form>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      )}

      {cost && (
        <Card title="Receipts and bills">
          <form action={receiptAction} className="mb-3 flex flex-wrap gap-2 text-sm">
            <input type="hidden" name="jobId" value={id} />
            <select className="inp" name="type">{["MATERIAL", "EQUIPMENT", "SUB", "OTHER"].map((t) => <option key={t}>{t}</option>)}</select>
            <select className="inp" name="vendorId"><option value="">No vendor</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
            <input className="inp flex-1" name="description" placeholder="Skid steer rental, 2 days" required />
            <input className="inp w-28" name="amount" placeholder="$ amount" required />
            <button className="btn-ghost">Record</button>
          </form>
          <table className="tbl">
            <thead><tr><th>Date</th><th>Description</th><th>Vendor</th><th className="num">Amount</th></tr></thead>
            <tbody>{job.materialReceipts.map((r) => <tr key={r.id}><td>{d(r.receivedAt)}</td><td>{r.description}</td><td>{r.vendor?.name ?? "—"}</td><td className="num">{fmtMoney(r.amountCents)}</td></tr>)}</tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
