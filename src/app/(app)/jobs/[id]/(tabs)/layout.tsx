import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canViewJob, canSeeCost } from "@/lib/permissions";
import { PageHeader, StageBadge } from "@/components/ui";
import { JobTabs } from "@/components/JobTabs";

export default async function JobLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const actor = toActor(user);
  const { id } = await params;
  const job = await prisma.job.findFirst({ where: { id, orgId: user.orgId }, include: { client: true, property: true } });
  if (!job || !canViewJob(actor, id)) notFound();
  const guest = user.role === "GUEST";
  const tabs = [
    ["", "Overview"],
    ...(!guest ? [["/sell", "Sales & design"]] : [["/sell", "Design"]]),
    ...(!guest || actor.grants.some((g) => g.jobId === id && g.scopes.includes("VIEW_SCHEDULE")) ? [["/build", "Build"]] : []),
    ...(!guest ? [["/changes", "Change orders"]] : []),
    ...(canSeeCost(actor) ? [["/money", "Money"]] : []),
    ...(!guest ? [["/warranty", "Warranty"]] : []),
  ] as [string, string][];
  return (
    <div>
      <PageHeader
        crumbs={[{ href: "/jobs", label: "Jobs" }]}
        title={<span className="flex items-center gap-3">#{job.number} {job.name} <StageBadge stage={job.stage} /></span>}
        subtitle={<>{job.client.name} · {job.property.street}, {job.property.city}, {job.property.state} {job.property.zip} · {job.jobType}</>}
      />
      <JobTabs base={`/jobs/${id}`} tabs={tabs} />
      {children}
    </div>
  );
}
