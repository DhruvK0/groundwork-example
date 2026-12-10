import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { Card, PageHeader } from "@/components/ui";

export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  if (user.role === "GUEST") redirect("/jobs");
  const { q } = await searchParams;
  const clients = await prisma.client.findMany({
    where: { orgId: user.orgId, ...(q ? { name: { contains: q, mode: "insensitive" } } : {}) },
    include: { properties: true, _count: { select: { jobs: true } } }, orderBy: { name: "asc" },
  });
  return (
    <div>
      <PageHeader title="Clients" subtitle="A client can own several properties. Addresses live on the property, once." actions={<Link className="btn" href="/clients/new">New client</Link>} />
      <form className="mb-4"><input className="inp" name="q" placeholder="Search clients" defaultValue={q} /></form>
      <Card>
        <table className="tbl">
          <thead><tr><th>Client</th><th>Contact</th><th>Properties</th><th className="num">Jobs</th></tr></thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id}>
                <td><Link className="font-medium hover:underline" href={`/clients/${c.id}`}>{c.name}</Link></td>
                <td className="text-stone-600">{c.email}<div className="text-xs">{c.phone}</div></td>
                <td>{c.properties.map((p) => <div key={p.id} className="text-sm">{p.street}, {p.city}{p.label ? <span className="text-xs text-stone-500"> · {p.label}</span> : null}</div>)}</td>
                <td className="num">{c._count.jobs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
