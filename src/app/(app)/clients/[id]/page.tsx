import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { addPropertyAction } from "../../../actions";
import { Card, PageHeader, StageBadge } from "@/components/ui";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user.role === "GUEST") redirect("/jobs");
  const { id } = await params;
  const c = await prisma.client.findFirst({ where: { id, orgId: user.orgId }, include: { properties: { include: { jobs: { orderBy: { number: "desc" } } } } } });
  if (!c) notFound();
  return (
    <div>
      <PageHeader title={c.name} subtitle={[c.email, c.phone].filter(Boolean).join(" · ")} crumbs={[{ href: "/clients", label: "Clients" }]} actions={<Link className="btn" href={`/jobs/new?clientId=${c.id}`}>New lead for this client</Link>} />
      <div className="grid gap-4 lg:grid-cols-2">
        {c.properties.map((p) => (
          <Card key={p.id} title={`${p.street}, ${p.city} ${p.state} ${p.zip}`} actions={p.label && <span className="text-xs text-stone-500">{p.label}</span>}>
            {p.notes && <p className="mb-2 text-sm text-stone-600">{p.notes}</p>}
            <table className="tbl"><tbody>
              {p.jobs.map((j) => <tr key={j.id}><td><Link className="hover:underline" href={`/jobs/${j.id}`}>#{j.number} {j.name}</Link></td><td><StageBadge stage={j.stage} /></td></tr>)}
              {p.jobs.length === 0 && <tr><td className="text-stone-500">No jobs at this property.</td></tr>}
            </tbody></table>
          </Card>
        ))}
        <Card title="Add a property">
          <form action={addPropertyAction} className="grid grid-cols-2 gap-3">
            <input type="hidden" name="clientId" value={c.id} />
            <div className="col-span-2"><label className="lbl">Street</label><input className="inp w-full" name="street" required /></div>
            <div><label className="lbl">City</label><input className="inp w-full" name="city" required /></div>
            <div className="flex gap-2"><div><label className="lbl">State</label><input className="inp w-16" name="state" defaultValue="MN" /></div><div><label className="lbl">ZIP</label><input className="inp w-24" name="zip" /></div></div>
            <div><label className="lbl">Label</label><input className="inp w-full" name="label" placeholder="Lake cabin" /></div>
            <div><label className="lbl">Site notes</label><input className="inp w-full" name="notes" placeholder="Gate code, dogs, access" /></div>
            <div className="col-span-2"><button className="btn-ghost">Add property</button></div>
          </form>
        </Card>
      </div>
    </div>
  );
}
