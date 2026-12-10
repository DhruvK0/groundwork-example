import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, toActor } from "@/lib/session";
import { canEditCatalog } from "@/lib/permissions";
import { Card, PageHeader } from "@/components/ui";
import { ItemForm } from "../ItemForm";

export default async function NewItem() {
  const user = await requireUser();
  if (!canEditCatalog(toActor(user))) redirect("/catalog");
  const [vendors, units] = await Promise.all([prisma.vendor.findMany({ where: { orgId: user.orgId } }), prisma.unitOfMeasure.findMany({ orderBy: { code: "asc" } })]);
  return <div className="max-w-2xl"><PageHeader title="New catalog item" crumbs={[{ href: "/catalog", label: "Catalog" }]} /><Card><ItemForm vendors={vendors} units={units} /></Card></div>;
}
