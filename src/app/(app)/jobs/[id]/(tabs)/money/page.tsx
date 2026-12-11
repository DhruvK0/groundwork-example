import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canSeeCost } from "@/lib/permissions";
import { Card, Badge, Empty, ErrorBanner, Stat } from "@/components/ui";
import { fmtMoney, fmtPct, fmtQty } from "@/lib/money";
import { billingItemAmounts, jobFinancials, costingByType, costingByTask } from "@/lib/billing";
import { STAGE_LABEL, type Stage } from "@/lib/lifecycle";
import { invoiceItemAction, progressInvoiceAction, sendInvoiceAction, voidInvoiceAction, manualPaymentAction, setRetainageAction, costEntryAction } from "../../../../../act/money";

const d = (x: Date | null | undefined) => (x ? x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const TONE = { DRAFT: "stone", SENT: "amber", PARTIAL: "amber", PAID: "green", VOID: "stone" } as const;

export default async function MoneyTab({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id } = await params;
  const { error } = await searchParams;
  if (!canSeeCost(actor)) return <Empty>You don&apos;t have access to job financials.</Empty>;
  const job = await prisma.job.findFirstOrThrow({ where: { id, orgId: user.orgId }, include: { commissionAccruals: { include: { user: true, rule: true }, orderBy: { earnedAt: "asc" } }, tasks: { orderBy: { sort: "asc" } } } });
  const office = ["OWNER", "OFFICE"].includes(user.role);
  const f = await jobFinancials(prisma, id);
  if (!f.contract.baseline) return <Empty>Billing starts when the proposal is signed.</Empty>;
  const { items } = await billingItemAmounts(prisma, id);
  const invoices = await prisma.invoice.findMany({ where: { jobId: id }, orderBy: { number: "asc" }, include: { lines: { orderBy: { sort: "asc" } }, payments: { orderBy: { receivedAt: "asc" } } } });
  const byType = await costingByType(prisma, id);
  const byTask = await costingByTask(prisma, id);
  const vendors = await prisma.vendor.findMany({ where: { orgId: user.orgId }, orderBy: { name: "asc" } });
  const w = f.wip;
  const actualMargin = w.contractCents ? Math.round(((w.contractCents - w.costToDateCents) / w.contractCents) * 10000) : null;

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Contract" value={fmtMoney(w.contractCents)} sub={`${fmtMoney(f.contract.baseValueCents)} + ${fmtMoney(f.contract.coValueCents)} COs`} />
        <Stat label="Est. cost" value={fmtMoney(f.estimatedCostCents)} sub={`margin ${fmtPct(f.contract.estMarginBps)}`} />
        <Stat label="Cost to date" value={fmtMoney(w.costToDateCents)} sub={f.workComplete ? `actual margin ${fmtPct(actualMargin)}` : `${fmtPct(w.pctCompleteBps)} complete (cost-to-cost)`} />
        <Stat label="Billed" value={fmtMoney(w.billedCents)} sub={w.overUnderCents >= 0 ? `${fmtMoney(w.overUnderCents)} overbilled` : `${fmtMoney(-w.overUnderCents)} underbilled`} warn={w.overUnderCents < 0 && -w.overUnderCents > w.contractCents * 0.1} />
        <Stat label="Collected" value={fmtMoney(w.collectedCents)} sub={`AR ${fmtMoney(w.arCents)}`} />
        <Stat label="Retainage held" value={fmtMoney(f.retainageHeld)} sub={`${fmtPct(job.retainageBps)} of progress bills`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Billing schedule" actions={<span className="text-xs text-stone-500">from the signed proposal</span>}>
          <table className="tbl">
            <thead><tr><th>Item</th><th>Bill at</th><th className="num">Amount</th><th>Status</th></tr></thead>
            <tbody>
              {items.filter((i) => !i.attachToId || !items.find((x) => x.id === i.attachToId)).map((i) => {
                const riders = items.filter((r) => r.attachToId === i.id);
                return (
                  <tr key={i.id}>
                    <td>{i.name}{riders.map((r) => <div key={r.id} className="text-xs text-amber-800">+ {r.name} ({fmtMoney(r.amount)})</div>)}</td>
                    <td className="text-xs text-stone-500">{i.trigger ? STAGE_LABEL[i.trigger as Stage] : i.kind === "CHANGE_ORDER" ? "on approval" : "—"}</td>
                    <td className="num">{fmtMoney(i.amount + riders.reduce((a, r) => a + r.amount, 0))}</td>
                    <td>
                      {i.invoice ? <Badge tone="green">Invoice #{i.invoice.number}</Badge> : office || user.role === "PM" ? (
                        <form action={invoiceItemAction} className="flex items-center gap-1">
                          <input type="hidden" name="itemId" value={i.id} />
                          <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="send" defaultChecked /> send</label>
                          <button className="btn-ghost py-0.5 text-xs">Invoice</button>
                        </form>
                      ) : <span className="text-xs text-stone-500">unbilled</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {office && (
            <div className="mt-3 flex flex-wrap gap-4 border-t border-stone-100 pt-3 text-sm">
              <form action={progressInvoiceAction} className="flex items-center gap-1">
                <input type="hidden" name="jobId" value={id} />
                <span className="text-xs text-stone-600">Progress bill to</span><input className="inp w-16" name="pct" placeholder="%" required /><span className="text-xs">%</span>
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="send" defaultChecked /> send</label>
                <button className="btn-ghost text-xs">Create</button>
              </form>
              <form action={setRetainageAction} className="flex items-center gap-1">
                <input type="hidden" name="jobId" value={id} />
                <span className="text-xs text-stone-600">Retainage</span><input className="inp w-14" name="pct" defaultValue={job.retainageBps / 100} /><span className="text-xs">%</span>
                <button className="btn-ghost text-xs">Set</button>
              </form>
            </div>
          )}
        </Card>

        <Card title="Job costing: estimate vs actual">
          <table className="tbl">
            <thead><tr><th>Type</th><th className="num">Estimated</th><th className="num">Actual</th><th className="num">Variance</th></tr></thead>
            <tbody>
              {byType.map((r) => (
                <tr key={r.type}><td>{r.type.toLowerCase()}</td><td className="num">{fmtMoney(r.estimated)}</td><td className="num">{fmtMoney(r.actual)}</td><td className={`num ${r.variance < 0 ? "text-red-700" : "text-moss-700"}`}>{fmtMoney(r.variance)}</td></tr>
              ))}
              <tr className="font-medium"><td>Total</td><td className="num">{fmtMoney(byType.reduce((a, r) => a + r.estimated, 0))}</td><td className="num">{fmtMoney(byType.reduce((a, r) => a + r.actual, 0))}</td><td className="num">{fmtMoney(byType.reduce((a, r) => a + r.variance, 0))}</td></tr>
            </tbody>
          </table>
          {f.warrantyCost > 0 && <p className="mt-2 text-xs text-stone-500">Warranty cost after closeout: {fmtMoney(f.warrantyCost)} (not in job margin).</p>}
          <h3 className="mt-4 mb-1 text-xs font-semibold uppercase text-stone-500">Labor by task</h3>
          <table className="tbl">
            <thead><tr><th>Task</th><th className="num">Est. h</th><th className="num">Actual h</th><th className="num">Cost</th></tr></thead>
            <tbody>{byTask.map((t) => <tr key={t.id}><td>{t.title}</td><td className="num">{fmtQty(t.estHours, 1)}</td><td className={`num ${t.actualHours > t.estHours && t.estHours > 0 ? "text-red-700" : ""}`}>{fmtQty(t.actualHours, 1)}</td><td className="num">{fmtMoney(t.actualCost)}</td></tr>)}</tbody>
          </table>
        </Card>
      </div>

      <Card title="Invoices and payments">
        {invoices.length === 0 ? <Empty>No invoices yet.</Empty> : (
          <div className="space-y-3">
            {invoices.map((inv) => {
              const paid = inv.payments.reduce((a, p) => a + p.amountCents, 0);
              const bal = inv.totalCents - paid;
              return (
                <div key={inv.id} className="rounded border border-stone-100 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><span className="font-medium">Invoice #{inv.number}</span><Badge tone={TONE[inv.status]}>{inv.status}</Badge><span className="text-xs text-stone-500">{inv.kind.toLowerCase().replace("_", " ")} · issued {d(inv.issuedAt)} · due {d(inv.dueAt)}{inv.reminders ? ` · ${inv.reminders} reminder(s)` : ""}</span></div>
                    <div className="tabular-nums">{fmtMoney(inv.totalCents)} {bal > 0 && inv.status !== "VOID" && <span className="text-xs text-stone-500">· balance {fmtMoney(bal)}</span>}</div>
                  </div>
                  <ul className="mt-1 text-xs text-stone-600">
                    {inv.lines.map((l) => <li key={l.id} className="flex justify-between"><span>{l.description}</span><span className="tabular-nums">{fmtMoney(l.amountCents)}</span></li>)}
                    {inv.retainageHeldCents > 0 && <li className="flex justify-between"><span>Less retainage held</span><span>-{fmtMoney(inv.retainageHeldCents)}</span></li>}
                    {inv.retainageReleasedCents > 0 && <li className="flex justify-between"><span>Retainage released</span><span>{fmtMoney(inv.retainageReleasedCents)}</span></li>}
                  </ul>
                  {inv.payments.map((p) => <div key={p.id} className="text-xs text-moss-700">Paid {fmtMoney(p.amountCents)} by {p.method.toLowerCase()} on {d(p.receivedAt)}{p.reference ? ` (${p.reference})` : ""}{p.feeCents ? `, fee ${fmtMoney(p.feeCents)} passed to client` : ""}{p.testMode ? " · test mode" : ""}</div>)}
                  {office && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {inv.status === "DRAFT" && <form action={sendInvoiceAction}><input type="hidden" name="id" value={inv.id} /><button className="btn-ghost text-xs">Send</button></form>}
                      {["SENT", "PARTIAL"].includes(inv.status) && (
                        <form action={manualPaymentAction} className="flex gap-1">
                          <input type="hidden" name="id" value={inv.id} />
                          <input className="inp w-24 text-xs" name="amount" placeholder={(bal / 100).toFixed(2)} />
                          <select className="inp text-xs" name="method">{["CHECK", "ACH", "CARD", "CASH", "OTHER"].map((m) => <option key={m}>{m}</option>)}</select>
                          <input className="inp w-24 text-xs" name="reference" placeholder="Check #" />
                          <button className="btn-ghost text-xs">Record payment</button>
                        </form>
                      )}
                      {inv.status !== "DRAFT" && inv.status !== "VOID" && <a className="btn-ghost text-xs" href={`/pay/${inv.token}`} target="_blank">Client pay link</a>}
                      {inv.payments.length === 0 && inv.status !== "VOID" && <form action={voidInvoiceAction}><input type="hidden" name="id" value={inv.id} /><button className="text-xs text-stone-500 underline">void</button></form>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Costs">
          {(office || user.role === "PM") && (
            <form action={costEntryAction} className="mb-3 flex flex-wrap gap-2 text-sm">
              <input type="hidden" name="jobId" value={id} />
              <select className="inp" name="type">{["MATERIAL", "LABOR", "EQUIPMENT", "SUB", "OTHER"].map((t) => <option key={t}>{t}</option>)}</select>
              <select className="inp" name="vendorId"><option value="">No vendor</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
              <select className="inp" name="taskId"><option value="">No task</option>{job.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
              <input className="inp flex-1" name="description" placeholder="Description" required />
              <input className="inp w-24" name="amount" placeholder="$" required />
              <button className="btn-ghost">Add</button>
            </form>
          )}
          <div className="max-h-72 overflow-auto">
            <table className="tbl">
              <thead><tr><th>Date</th><th>Type</th><th>Description</th><th className="num">Amount</th></tr></thead>
              <tbody>{[...f.costs].sort((a, b) => +b.date - +a.date).map((c) => <tr key={c.id}><td>{d(c.date)}</td><td className="text-xs">{c.type}</td><td>{c.description}</td><td className="num">{fmtMoney(c.amountCents)}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
        <Card title="Commissions on this job">
          {job.commissionAccruals.length === 0 ? <p className="text-sm text-stone-500">None accrued.</p> : (
            <table className="tbl">
              <thead><tr><th>Who</th><th>Source</th><th className="num">Basis</th><th className="num">Amount</th><th>Paid</th></tr></thead>
              <tbody>{job.commissionAccruals.map((a) => <tr key={a.id}><td>{a.user.name}</td><td className="text-xs">{a.source.split(":")[0].replace("_", " ")} · {a.rule.basis === "PRICE" ? "% of price" : "% of GP"}</td><td className="num">{fmtMoney(a.basisCents)}</td><td className="num">{fmtMoney(a.amountCents)}</td><td>{a.paidAt ? d(a.paidAt) : <Badge tone="amber">owed</Badge>}</td></tr>)}</tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
