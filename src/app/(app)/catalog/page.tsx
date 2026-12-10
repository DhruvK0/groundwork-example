import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canEditCatalog, canSeeCost } from "@/lib/permissions";
import { fmtMoney, fmtPct } from "@/lib/money";
import { Card, PageHeader, Badge } from "@/components/ui";
import { createVendorAction } from "../../actions";

export default async function Catalog({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  if (!canSeeCost(actor) && user.role !== "DESIGNER") redirect("/jobs");
  const { q, type } = await searchParams;
  const items = await prisma.catalogItem.findMany({
    where: { orgId: user.orgId, ...(type ? { type: type as never } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }, { category: { contains: q, mode: "insensitive" } }] } : {}) },
    include: { preferredVendor: true, _count: { select: { conversions: true, vendorPrices: true } } }, orderBy: [{ type: "asc" }, { category: "asc" }, { name: "asc" }],
  });
  const vendors = await prisma.vendor.findMany({ where: { orgId: user.orgId }, include: { _count: { select: { prices: true } } }, orderBy: { name: "asc" } });
  const showCost = canSeeCost(actor);
  return (
    <div>
      <PageHeader title="Catalog" subtitle={`${items.length} items. Estimate in natural units; buy in purchasing units.`} actions={canEditCatalog(actor) && <Link className="btn" href="/catalog/new">New item</Link>} />
      <form className="mb-4 flex gap-2">
        <input className="inp" name="q" placeholder="Search name, SKU, category" defaultValue={q} />
        <select className="inp" name="type" defaultValue={type ?? ""}><option value="">All types</option>{["MATERIAL", "LABOR", "EQUIPMENT", "SUB", "OTHER"].map((t) => <option key={t} value={t}>{t.toLowerCase()}</option>)}</select>
        <button className="btn-ghost">Filter</button>
      </form>
      <div className="grid gap-4 xl:grid-cols-4">
        <Card className="xl:col-span-3">
          <table className="tbl">
            <thead><tr><th>Item</th><th>Type</th><th>Category</th><th>Estimate in</th><th>Buy in</th>{showCost && <th className="num">Cost / est. unit</th>}{showCost && <th className="num">Markup</th>}<th>Preferred vendor</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td><Link className="font-medium hover:underline" href={`/catalog/${i.id}`}>{i.name}</Link><div className="text-xs text-stone-400">{i.sku}</div></td>
                  <td><Badge>{i.type.toLowerCase()}</Badge></td>
                  <td className="text-stone-600">{i.category}</td>
                  <td>{i.estUnit}</td>
                  <td>{i.purchaseUnit}{i.estUnit !== i.purchaseUnit && i._count.conversions === 0 && <span className="ml-1 text-xs text-red-700">no conversion</span>}</td>
                  {showCost && <td className="num">{fmtMoney(i.unitCostCents)}</td>}
                  {showCost && <td className="num">{fmtPct(i.markupBps)}</td>}
                  <td className="text-stone-600">{i.preferredVendor?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Vendors">
          <ul className="space-y-1 text-sm">{vendors.map((v) => <li key={v.id}>{v.name} <span className="text-xs text-stone-500">{v._count.prices} prices</span></li>)}</ul>
          {canEditCatalog(actor) && (
            <form action={createVendorAction} className="mt-3 space-y-2">
              <input className="inp w-full" name="name" placeholder="New vendor name" required />
              <input className="inp w-full" name="email" placeholder="Email" />
              <button className="btn-ghost">Add vendor</button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
