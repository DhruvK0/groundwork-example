import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { createJobAction } from "../../../actions";
import { Card, PageHeader, Empty } from "@/components/ui";

const SOURCES = ["WEB_FORM", "PHONE", "REFERRAL", "REPEAT_CLIENT", "HOME_SHOW", "IMPORT", "OTHER"];
const TYPES = ["Patio", "Retaining wall", "Outdoor kitchen", "Planting", "Full yard", "Driveway", "Irrigation", "Lighting", "Other"];

export default async function NewJob({ searchParams }: { searchParams: Promise<{ clientId?: string }> }) {
  const user = await requireUser();
  const { clientId } = await searchParams;
  const clients = await prisma.client.findMany({ where: { orgId: user.orgId, ...(clientId ? { id: clientId } : {}) }, include: { properties: true }, orderBy: { name: "asc" } });
  const sales = await prisma.user.findMany({ where: { orgId: user.orgId, role: { in: ["SALES", "OWNER"] } } });
  const props = clients.flatMap((c) => c.properties.map((p) => ({ c, p })));
  return (
    <div className="max-w-3xl">
      <PageHeader title="New lead" subtitle="This becomes the job record. Everything later attaches to it." crumbs={[{ href: "/jobs", label: "Jobs" }]} />
      {props.length === 0 ? <Empty>Add a client with a property first. <Link className="underline" href="/clients/new">New client</Link></Empty> : (
        <Card>
          <form action={createJobAction} className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="lbl">Client & property</label>
              <select className="inp w-full" name="propertyId" required>
                {props.map(({ c, p }) => <option key={p.id} value={p.id}>{c.name} — {p.street}, {p.city}{p.label ? ` (${p.label})` : ""}</option>)}
              </select>
              <div className="mt-1 text-xs text-stone-500">New client? <Link className="underline" href="/clients/new">Add them first</Link>.</div>
            </div>
            <div className="col-span-2"><label className="lbl">Job name</label><input className="inp w-full" name="name" required placeholder="Backyard patio & fire pit" /></div>
            <div><label className="lbl">Job type</label><select className="inp w-full" name="jobType">{TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="lbl">Salesperson</label><select className="inp w-full" name="salespersonId" defaultValue={user.role === "SALES" ? user.id : ""}><option value="">Unassigned</option>{sales.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
            <div><label className="lbl">Lead source</label><select className="inp w-full" name="source">{SOURCES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ").toLowerCase()}</option>)}</select></div>
            <div><label className="lbl">Source detail</label><input className="inp w-full" name="sourceDetail" placeholder="Referred by…" /></div>
            <div><label className="lbl">Budget low ($)</label><input className="inp w-full" name="budgetLow" inputMode="decimal" /></div>
            <div><label className="lbl">Budget high ($)</label><input className="inp w-full" name="budgetHigh" inputMode="decimal" /></div>
            <div><label className="lbl">Desired timing</label><input className="inp w-full" name="desiredTiming" placeholder="Before Memorial Day" /></div>
            <div className="flex gap-4">
              <div><label className="lbl">Decision-maker on call?</label><select className="inp" name="decisionMakerPresent"><option value="">?</option><option value="yes">Yes</option><option value="no">No</option></select></div>
              <div><label className="lbl">In service area?</label><select className="inp" name="inServiceArea"><option value="">?</option><option value="yes">Yes</option><option value="no">No</option></select></div>
            </div>
            <div className="col-span-2"><label className="lbl">What they want</label><textarea className="inp w-full" rows={3} name="description" /></div>
            <div className="col-span-2"><button className="btn">Create lead</button></div>
          </form>
        </Card>
      )}
    </div>
  );
}
