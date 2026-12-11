import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Card, ErrorBanner } from "@/components/ui";
import { importLeadsAction } from "../../../act/sell";

export default async function ImportLeads({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.orgId } });
  return (
    <div className="max-w-3xl">
      <PageHeader title="Import leads" crumbs={[{ href: "/pipeline", label: "Pipeline" }]} subtitle="Bring in leads from a spreadsheet, a home show list or another system." />
      <ErrorBanner error={error} />
      <Card title="CSV file">
        <form action={importLeadsAction} className="space-y-3 text-sm" encType="multipart/form-data">
          <input type="file" name="file" accept=".csv,text/csv" />
          <p className="text-stone-600">Or paste CSV:</p>
          <textarea className="inp h-32 w-full font-mono text-xs" name="csv" placeholder={"name,email,phone,street,city,state,zip,project,type,budget,source,notes\nPat Lee,pat@example.com,555-0100,12 Elm St,Edina,MN,55424,Backyard patio,Patio,25000,Home show,Wants fire pit"} />
          <p className="text-xs text-stone-500">Required columns: <code>name</code>, <code>street</code>. Optional: email, phone, city, state, zip, project, type, budget, source, notes. Each row becomes a client, a property and a job in the Lead stage.</p>
          <button className="btn">Import</button>
        </form>
      </Card>
      <Card title="Web lead form" className="mt-4">
        <p className="text-sm">Put this link on your website. Leads land in the pipeline as Web form leads: <a className="text-moss-700 underline" href={`/f/${org.slug}`} target="_blank">/f/{org.slug}</a></p>
      </Card>
    </div>
  );
}
