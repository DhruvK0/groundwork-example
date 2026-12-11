import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { proposalDocument, CONSENT_TEXT, validateSelection } from "@/lib/sell";
import { fmtMoney } from "@/lib/money";
import { PublicShell } from "@/components/PublicShell";
import { SignaturePad } from "@/components/SignaturePad";
import { ErrorBanner } from "@/components/ui";
import { signProposalAction, markProposalViewed } from "../../act/public";

export const dynamic = "force-dynamic";

export default async function ProposalPortal({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ opt?: string | string[]; alt?: string | string[]; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const p = await prisma.proposal.findUnique({ where: { token }, include: { job: { include: { org: true, client: true } } } });
  if (!p || p.status === "DRAFT") notFound();
  await markProposalViewed(token);
  const signed = p.status === "ACCEPTED";
  const sel = signed ? p.selectedOptionIds : ([] as string[]).concat(sp.opt ?? [], sp.alt ?? []).filter((x) => x && x !== "none");
  const doc = await proposalDocument(prisma, p.id, sel);
  const v = doc.clientView;
  const selErr = validateSelection(doc.est.options, doc.chosen);
  const images = p.imageIds.length ? await prisma.attachment.findMany({ where: { id: { in: p.imageIds }, jobId: p.jobId } }) : [];
  const groups = new Map<string, typeof v.options>();
  for (const o of v.options.filter((o) => o.kind === "ALTERNATE")) groups.set(o.group ?? o.id, [...(groups.get(o.group ?? o.id) ?? []), o]);
  const addOns = v.options.filter((o) => o.kind === "ADD_ON");
  const sig = signed ? await prisma.signature.findFirst({ where: { entity: "Proposal", entityId: p.id } }) : null;
  const depositInv = signed ? await prisma.invoice.findFirst({ where: { jobId: p.jobId, kind: "DEPOSIT" } }) : null;
  return (
    <PublicShell org={v.company}>
      <ErrorBanner error={sp.error} />
      <h1 className="text-2xl font-semibold">{v.job}</h1>
      <p className="text-sm text-stone-600">Proposal #{v.proposal} for {v.client} · {v.property}</p>
      {p.status === "SUPERSEDED" && <div className="mt-3 rounded bg-amber-50 p-3 text-sm text-amber-900">This proposal was replaced by a newer one. Please use the latest link we sent.</div>}
      {v.intro && <p className="mt-4 whitespace-pre-wrap">{v.intro}</p>}
      {images.length > 0 && <div className="mt-4 grid grid-cols-2 gap-2">{images.map((a) => <img key={a.id} src={`/api/files/${a.id}?t=${token}`} alt={a.filename} className="rounded border" />)}</div>}

      <h2 className="mt-6 mb-2 text-lg font-semibold">Scope</h2>
      <div className="space-y-3">
        {v.scope.map((s, i) => (
          <div key={i} className="rounded-lg border border-stone-200 bg-white p-4">
            <div className="flex justify-between font-medium"><span>{s.name}{s.option && <span className="ml-2 text-xs text-amber-700">option</span>}</span><span>{fmtMoney(s.price)}</span></div>
            {s.note && <p className="text-sm text-stone-600">{s.note}</p>}
            <ul className="mt-1 list-disc pl-5 text-sm text-stone-700">{s.items.map((it, k) => <li key={k}>{it}</li>)}</ul>
          </div>
        ))}
      </div>

      {v.options.length > 0 && !signed && (
        <form className="mt-6 rounded-lg border border-stone-200 bg-white p-4">
          <h2 className="mb-2 text-lg font-semibold">Choose your options</h2>
          {[...groups.entries()].map(([g, os]) => (
            <fieldset key={g} className="mb-3"><legend className="text-sm font-medium">Choose one</legend>
              <label className="flex gap-2 text-sm"><input type="radio" name="alt" value="none" defaultChecked={!os.some((o) => o.selected)} />Keep the base design</label>
              {os.map((o) => <label key={o.id} className="flex gap-2 text-sm"><input type="radio" name="alt" value={o.id} defaultChecked={o.selected} />{o.name} <span className="text-stone-500">+{fmtMoney(o.price)}</span></label>)}
            </fieldset>
          ))}
          {addOns.map((o) => <label key={o.id} className="flex gap-2 text-sm"><input type="checkbox" name="opt" value={o.id} defaultChecked={o.selected} />{o.name} <span className="text-stone-500">+{fmtMoney(o.price)}</span></label>)}
          <button className="btn-ghost mt-2">Update total</button>
        </form>
      )}

      <div className="mt-6 rounded-lg border-2 border-moss-600 bg-white p-4">
        <div className="flex justify-between text-lg font-semibold"><span>Total</span><span>{fmtMoney(v.totalPrice)}</span></div>
        <table className="tbl mt-2"><tbody>{v.paymentSchedule.map((r, i) => <tr key={i}><td>{r.name}</td><td className="num">{r.pct}%</td><td className="num">{fmtMoney(r.amount)}</td></tr>)}</tbody></table>
      </div>

      <details className="mt-4 text-sm"><summary className="cursor-pointer font-medium">Terms</summary><p className="mt-2 whitespace-pre-wrap text-stone-700">{v.terms}</p></details>

      {signed ? (
        <div className="mt-6 rounded-lg bg-moss-50 p-4 text-sm">
          <b>Signed</b> by {sig?.signerName} on {sig?.signedAt.toLocaleString()}. Document fingerprint {sig?.docHash.slice(0, 16)}…
          {depositInv && <div className="mt-2"><a className="btn" href={`/pay/${depositInv.token}`}>View deposit invoice</a></div>}
        </div>
      ) : p.status === "SUPERSEDED" ? null : (
        <form action={signProposalAction} className="mt-6 space-y-3 rounded-lg border border-stone-200 bg-white p-4">
          <h2 className="text-lg font-semibold">Accept and sign</h2>
          <input type="hidden" name="token" value={token} />
          {doc.chosen.map((o) => <input key={o} type="hidden" name="opt" value={o} />)}
          {selErr && <div className="text-sm text-red-700">{selErr}</div>}
          <SignaturePad consentText={CONSENT_TEXT} defaultName={p.job.client.name} defaultEmail={p.job.client.email ?? ""} />
          <button className="btn" disabled={!!selErr}>Sign for {fmtMoney(v.totalPrice)} and continue to deposit</button>
        </form>
      )}
    </PublicShell>
  );
}
