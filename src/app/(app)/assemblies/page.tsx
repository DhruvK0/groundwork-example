import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canEditCatalog, canSeeCost } from "@/lib/permissions";
import { Card, PageHeader } from "@/components/ui";
import { createAssemblyAction } from "../../actions";

export default async function Assemblies() {
  const user = await requireUser();
  const actor = toActor(user);
  if (!canSeeCost(actor)) redirect("/jobs");
  const list = await prisma.assembly.findMany({ where: { orgId: user.orgId }, include: { inputs: { orderBy: { sort: "asc" } }, _count: { select: { components: true, lines: true } } }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  return (
    <div>
      <PageHeader title="Assemblies" subtitle="Reusable bundles of labor, material and equipment, driven by a few measurements." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <table className="tbl">
            <thead><tr><th>Assembly</th><th>Category</th><th>Inputs</th><th className="num">Components</th><th className="num">Used</th></tr></thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td><Link className="font-medium hover:underline" href={`/assemblies/${a.id}`}>{a.name}</Link><div className="text-xs text-stone-500">{a.description}</div></td>
                  <td>{a.category}</td>
                  <td className="text-xs text-stone-600">{a.inputs.map((i) => i.label).join(", ")}</td>
                  <td className="num">{a._count.components}</td>
                  <td className="num">{a._count.lines}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        {canEditCatalog(actor) && (
          <Card title="New assembly">
            <form action={createAssemblyAction} className="space-y-2 text-sm">
              <input className="inp w-full" name="name" required placeholder="Gravel path" />
              <input className="inp w-full" name="category" placeholder="Category" />
              <input className="inp w-full" name="description" placeholder="What it includes" />
              <div className="flex gap-2"><input className="inp w-1/3" name="primaryKey" defaultValue="area" /><input className="inp w-1/3" name="primaryLabel" defaultValue="Area" /><input className="inp w-1/3" name="primaryUnit" defaultValue="sqft" /></div>
              <p className="text-xs text-stone-500">Main input: key, label, unit. Add more inputs and components next.</p>
              <button className="btn">Create</button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
