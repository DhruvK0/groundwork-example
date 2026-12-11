import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
(async () => {
  const users = await db.user.findMany();
  const jobs = await db.job.findMany({ include: { changeOrders: true, proposals: true, invoices: true, client: true } });
  const org = await db.organization.findFirstOrThrow();
  const pick = (r: string) => users.find((u) => u.role === r)!;
  const ip = jobs.find((j) => j.stage === "IN_PROGRESS")!;
  const pages = ["/", "/pipeline", "/pipeline/import", "/design", "/jobs", "/schedule", "/crew", "/invoices", "/reports/wip", "/reports/wip?all=1", "/commissions", "/integrations/quickbooks", "/outbox", "/warranty", "/settings", "/audit", "/catalog", "/assemblies", "/clients"];
  for (const j of jobs) for (const t of ["", "/sell", "/build", "/changes", "/money", "/warranty"]) pages.push(`/jobs/${j.id}${t}`);
  for (const co of ip.changeOrders) pages.push(`/jobs/${ip.id}/changes/${co.id}`);
  const pub = [`/f/${org.slug}`, ...jobs.flatMap((j) => j.proposals.map((p) => `/p/${p.token}`)), ...jobs.flatMap((j) => j.invoices.map((i) => `/pay/${i.token}`)), ...ip.changeOrders.map((c) => `/co/${c.token}`), ...jobs.map((j) => `/portal/${j.client.portalToken}`)];
  let bad = 0;
  for (const role of ["OWNER", "SALES", "PM", "CREW", "OFFICE", "DESIGNER", "ESTIMATOR", "GUEST"]) {
    const u = pick(role); if (!u) continue;
    for (const p of pages) {
      const r = await fetch((process.env.BASE ?? "http://localhost:3000") + p, { headers: { cookie: `gw_user=${u.id}` }, redirect: "manual" });
      const body = r.status === 200 ? await r.text() : "";
      if (r.status >= 500 || /Application error|Unhandled Runtime/.test(body)) { bad++; console.log(role, p, r.status); }
    }
  }
  for (const p of pub) { const r = await fetch((process.env.BASE ?? "http://localhost:3000") + p); if (r.status !== 200) { bad++; console.log("public", p, r.status); } }
  console.log("pages", pages.length, "public", pub.length, "bad", bad);
  await db.$disconnect();
})();
