import { PrismaClient, Prisma } from "@prisma/client";
import { ITEMS, VENDORS, ASSEMBLIES, MAT_MARKUP } from "./seed-data";
import { UNIVERSAL_UNITS, UNIVERSAL_CONVERSIONS } from "../src/lib/units";
import { createJob, transitionJob, addAssemblyLine, addItemLine, costPerEstUnit } from "../src/lib/services";
import type { Stage } from "../src/lib/lifecycle";

const db = new PrismaClient();
const D = (n: number) => new Prisma.Decimal(n);
const days = (n: number) => new Date(Date.now() - n * 86400000);

async function reset() {
  // order matters (FKs)
  for (const t of ["AuditLog", "Comment", "Attachment", "JobStageEvent", "EstimateLine", "EstimateSection", "EstimateOption", "Estimate", "GuestGrant", "Job", "Property", "Client", "AssemblyComponent", "AssemblyInput", "Assembly", "VendorPrice", "UnitConversion", "CatalogItem", "Vendor", "UnitOfMeasure", "User", "Organization"]) {
    await db.$executeRawUnsafe(`DELETE FROM "${t}"`);
  }
}

async function main() {
  await reset();
  const org = await db.organization.create({ data: { name: "Cedar & Stone Outdoor Living", targetMarginBps: 4000 } });

  // ── Users ──
  const U = async (name: string, email: string, role: Prisma.UserCreateInput["role"], title?: string) =>
    db.user.create({ data: { orgId: org.id, name, email, role, title } });
  const owner = await U("Maya Ortiz", "maya@cedarstone.example", "OWNER", "Owner");
  const sales1 = await U("Jordan Lee", "jordan@cedarstone.example", "SALES", "Design-build consultant");
  const sales2 = await U("Sam Whitaker", "sam@cedarstone.example", "SALES", "Design-build consultant");
  const designer = await U("Alex Chen", "alex@cedarstone.example", "DESIGNER", "Landscape designer");
  const estimator = await U("Riley Brooks", "riley@cedarstone.example", "ESTIMATOR", "Estimator");
  const pm = await U("Casey Morgan", "casey@cedarstone.example", "PM", "Production manager");
  await U("Pat Kim", "pat@cedarstone.example", "OFFICE", "Office & bookkeeping");
  // 3 crews (crew entity arrives in Phase 4; leads seeded as users now)
  await U("Diego Ramirez", "diego@cedarstone.example", "CREW", "Hardscape crew lead");
  await U("Tom Becker", "tom@cedarstone.example", "CREW", "Planting crew lead");
  await U("Lena Novak", "lena@cedarstone.example", "CREW", "Irrigation & lighting crew lead");
  const freelancer = await U("Priya Natarajan", "priya@studio-pn.example", "GUEST", "Freelance designer");

  // ── Units ──
  for (const u of UNIVERSAL_UNITS) await db.unitOfMeasure.create({ data: { code: u.code, name: u.name, dimension: u.dimension as never } });
  for (const c of UNIVERSAL_CONVERSIONS) await db.unitConversion.create({ data: { fromUnit: c.fromUnit, toUnit: c.toUnit, factor: D(c.factor), note: "Universal" } });

  // ── Vendors ──
  const vendorId: Record<string, string> = {};
  for (const v of VENDORS) vendorId[v.key] = (await db.vendor.create({ data: { orgId: org.id, name: v.name } })).id;

  // ── Catalog ──
  const itemId: Record<string, string> = {};
  for (const it of ITEMS) {
    const markupBps = Math.round((it.markup ?? MAT_MARKUP) * 100);
    const item = await db.catalogItem.create({
      data: {
        orgId: org.id, sku: it.sku, name: it.name, type: it.type, category: it.category, estUnit: it.estUnit, purchaseUnit: it.purchaseUnit,
        purchaseIncrement: D(it.inc ?? 1), unitCostCents: 0, markupBps, preferredVendorId: it.vendor ? vendorId[it.vendor] : null,
      },
    });
    itemId[it.sku] = item.id;
    for (const [from, to, f] of it.conv ?? []) await db.unitConversion.create({ data: { itemId: item.id, fromUnit: from, toUnit: to, factor: D(f) } });
    const priceCents = Math.round(it.price * 100);
    if (it.vendor) {
      // price history: 2 older prices then current
      await db.vendorPrice.create({ data: { vendorId: vendorId[it.vendor], itemId: item.id, unit: it.purchaseUnit, costCents: Math.round(priceCents * 0.92), effectiveAt: days(400) } });
      await db.vendorPrice.create({ data: { vendorId: vendorId[it.vendor], itemId: item.id, unit: it.purchaseUnit, costCents: Math.round(priceCents * 0.97), effectiveAt: days(200) } });
      await db.vendorPrice.create({ data: { vendorId: vendorId[it.vendor], itemId: item.id, unit: it.purchaseUnit, costCents: priceCents, effectiveAt: days(30) } });
    }
    if (it.alt) await db.vendorPrice.create({ data: { vendorId: vendorId[it.alt], itemId: item.id, unit: it.purchaseUnit, costCents: Math.round(priceCents * 1.06), effectiveAt: days(45) } });
    const edges = [...UNIVERSAL_CONVERSIONS, ...(it.conv ?? []).map(([fromUnit, toUnit, factor]) => ({ fromUnit, toUnit, factor, itemId: item.id }))];
    const unitCost = costPerEstUnit(priceCents, it.purchaseUnit, it.estUnit, edges, item.id);
    if (unitCost == null) throw new Error(`No conversion for ${it.sku}`);
    await db.catalogItem.update({ where: { id: item.id }, data: { unitCostCents: unitCost } });
  }

  // ── Assemblies ──
  const asmId: Record<string, string> = {};
  for (const a of ASSEMBLIES) {
    const created = await db.assembly.create({
      data: {
        orgId: org.id, name: a.name, category: a.category, description: a.description, primaryUnit: a.primaryUnit,
        inputs: { create: a.inputs.map(([key, label, unit, def], i) => ({ key, label, unit, defaultValue: D(def), sort: i })) },
        components: { create: a.components.map(([sku, f, w], i) => { if (!itemId[sku]) throw new Error(sku); return { itemId: itemId[sku], qtyFormula: f, wasteBps: Math.round((w ?? 0) * 100), sort: i }; }) },
      },
    });
    asmId[a.name] = created.id;
  }

  // ── Clients, properties, jobs ──
  const PATH: Stage[] = ["LEAD", "SITE_VISIT", "DESIGN", "ESTIMATE", "PROPOSAL_SENT", "WON", "CONTRACTED", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE", "FINAL_INVOICE", "CLOSED", "WARRANTY", "ARCHIVED"];
  type Sec = { name: string; option?: string; asm?: [string, Record<string, number>][]; items?: [string, number][] };
  type JobSeed = {
    client: string; email: string; phone: string; street: string; city: string; name: string; jobType: string; stage: Stage;
    sales: string; source: Prisma.JobCreateInput["source"]; budget: [number, number]; age: number; description: string;
    sections?: Sec[]; options?: { key: string; name: string; kind: "ALTERNATE" | "ADD_ON"; group?: string }[];
  };
  const S = { a: sales1.id, b: sales2.id };
  const JOBS: JobSeed[] = [
    { client: "Hannah & Mark Doyle", email: "doyle@example.com", phone: "555-0101", street: "14 Birchwood Ln", city: "Maple Grove", name: "Backyard patio & fire pit", jobType: "Patio", stage: "LEAD", sales: S.a, source: "WEB_FORM", budget: [25000, 40000], age: 2, description: "Wants a patio off the kitchen and a gas fire pit. Two dogs." },
    { client: "Rafael Gutierrez", email: "rgutierrez@example.com", phone: "555-0102", street: "882 Summit Ave", city: "Edina", name: "Front walk & entry planting", jobType: "Planting", stage: "SITE_VISIT", sales: S.b, source: "REFERRAL", budget: [15000, 25000], age: 6, description: "Referral from the Okafor job. Crumbling concrete walk." },
    { client: "Okafor Family", email: "okafor@example.com", phone: "555-0103", street: "301 Lakeview Dr", city: "Wayzata", name: "Lakeside terrace & walls", jobType: "Retaining wall", stage: "DESIGN", sales: S.a, source: "REPEAT_CLIENT", budget: [90000, 140000], age: 18, description: "Steep slope to lake. Terraced walls, stair, planting." },
    { client: "Grace Liu", email: "gliu@example.com", phone: "555-0104", street: "57 Oak Hollow Ct", city: "Plymouth", name: "Paver patio & lighting", jobType: "Patio", stage: "ESTIMATE", sales: S.b, source: "WEB_FORM", budget: [30000, 45000], age: 25, description: "Replace deck with paver patio, add lighting.",
      sections: [{ name: "Patio", asm: [["Paver patio", { area: 520, edge: 70 }]] }, { name: "Lighting", asm: [["Low-voltage lighting", { path: 6, up: 4 }]] }] },
    { client: "Ben & Ellie Foster", email: "foster@example.com", phone: "555-0105", street: "1190 Ridge Rd", city: "Minnetonka", name: "Outdoor kitchen & patio", jobType: "Outdoor kitchen", stage: "PROPOSAL_SENT", sales: S.a, source: "HOME_SHOW", budget: [70000, 100000], age: 34, description: "Entertaining space: kitchen island, patio, planting.",
      options: [{ key: "blue", name: "Upgrade: bluestone patio instead of pavers", kind: "ALTERNATE", group: "patio" }, { key: "light", name: "Add-on: landscape lighting", kind: "ADD_ON" }],
      sections: [
        { name: "Outdoor kitchen", asm: [["Outdoor kitchen island", { length: 12, grills: 1, doors: 2 }]] },
        { name: "Patio (pavers)", asm: [["Paver patio", { area: 600, edge: 80, pattern: 1.15 }]] },
        { name: "Patio (bluestone alternate)", option: "blue", asm: [["Bluestone patio on stone dust", { area: 600 }]] },
        { name: "Planting", asm: [["Planting bed", { area: 450, edge: 70 }]] },
        { name: "Lighting", option: "light", asm: [["Low-voltage lighting", { path: 8, up: 8 }]] },
      ] },
    { client: "Nora Haddad", email: "nhaddad@example.com", phone: "555-0106", street: "44 Prairie View", city: "Eden Prairie", name: "Driveway replacement", jobType: "Driveway", stage: "LOST", sales: S.b, source: "PHONE", budget: [35000, 50000], age: 60, description: "Permeable driveway; HOA approval needed.",
      sections: [{ name: "Driveway", asm: [["Permeable paver driveway", { area: 900, edge: 130 }]] }] },
    { client: "Theo & Ana Brandt", email: "brandt@example.com", phone: "555-0107", street: "9 Willow Bend", city: "Minnetonka", name: "Pool surround & walls", jobType: "Patio", stage: "WON", sales: S.a, source: "REFERRAL", budget: [60000, 80000], age: 40, description: "Paver surround for new pool, short seat wall.",
      sections: [{ name: "Pool surround", asm: [["Paver patio", { area: 900, edge: 140, pattern: 1.1 }]] }, { name: "Seat wall", asm: [["Segmental retaining wall", { length: 24, height: 1.5 }]] }] },
    { client: "Priya & Dev Shah", email: "shah@example.com", phone: "555-0108", street: "260 Elm St", city: "St. Louis Park", name: "Backyard renovation", jobType: "Full yard", stage: "CONTRACTED", sales: S.b, source: "WEB_FORM", budget: [50000, 70000], age: 55, description: "Patio, lawn, planting, irrigation.",
      sections: [{ name: "Patio", asm: [["Paver patio", { area: 380, edge: 55 }]] }, { name: "Lawn", asm: [["Sod lawn", { area: 1800 }]] }, { name: "Planting", asm: [["Planting bed", { area: 600, edge: 110 }]] }, { name: "Irrigation", asm: [["Drip irrigation zones", { zones: 4, drip: 700, main: 140 }]] }] },
    { client: "Marcus Webb", email: "mwebb@example.com", phone: "555-0109", street: "73 Highland Ter", city: "Golden Valley", name: "Retaining wall rebuild", jobType: "Retaining wall", stage: "SCHEDULED", sales: S.a, source: "PHONE", budget: [30000, 45000], age: 70, description: "Failing timber wall, 60 lf, replace with block.",
      sections: [{ name: "Wall", asm: [["Segmental retaining wall", { length: 60, height: 3.5, access: 1.2 }]] }, { name: "Restoration", asm: [["Sod lawn", { area: 600 }]], items: [["OT-PERMIT", 1]] }] },
    { client: "Claire Dubois", email: "cdubois@example.com", phone: "555-0110", street: "18 Cedar Point", city: "Excelsior", name: "Bluestone terrace & planting", jobType: "Patio", stage: "IN_PROGRESS", sales: S.b, source: "REFERRAL", budget: [45000, 60000], age: 85, description: "Bluestone terrace, perennial gardens.",
      sections: [{ name: "Terrace", asm: [["Bluestone patio on stone dust", { area: 480 }]] }, { name: "Gardens", asm: [["Planting bed", { area: 900, edge: 140, perennials: 120, shrubs: 18 }]] }] },
    { client: "Okafor Family", email: "okafor@example.com", phone: "555-0103", street: "12 Pine Cabin Rd", city: "Nisswa", name: "Cabin fire pit patio", jobType: "Patio", stage: "SUBSTANTIALLY_COMPLETE", sales: S.a, source: "REPEAT_CLIENT", budget: [20000, 30000], age: 100, description: "Second property (lake cabin). Small paver patio and path lights.",
      sections: [{ name: "Patio", asm: [["Paver patio", { area: 320, edge: 65, access: 1.3 }]] }, { name: "Lighting", asm: [["Low-voltage lighting", { path: 6, up: 2 }]] }] },
    { client: "Jenna Park", email: "jpark@example.com", phone: "555-0111", street: "500 Maple St", city: "Hopkins", name: "Concrete pad & planting", jobType: "Planting", stage: "FINAL_INVOICE", sales: S.b, source: "WEB_FORM", budget: [15000, 22000], age: 120, description: "Shed pad and foundation planting.",
      sections: [{ name: "Shed pad", asm: [["Concrete pad", { area: 160 }]] }, { name: "Foundation planting", asm: [["Planting bed", { area: 350, edge: 60, evergreens: 8 }]] }] },
    { client: "Walter & June Price", email: "wprice@example.com", phone: "555-0112", street: "77 Fairway Dr", city: "Edina", name: "Irrigation & lighting retrofit", jobType: "Irrigation", stage: "CLOSED", sales: S.a, source: "REPEAT_CLIENT", budget: [12000, 18000], age: 160, description: "Add drip zones and lighting to existing gardens.",
      sections: [{ name: "Irrigation", asm: [["Drip irrigation zones", { zones: 3, drip: 500, main: 90 }]] }, { name: "Lighting", asm: [["Low-voltage lighting", { path: 10, up: 6 }]] }] },
    { client: "Sofia Romano", email: "sromano@example.com", phone: "555-0113", street: "6 Orchard Ln", city: "Wayzata", name: "Front entry & walls", jobType: "Retaining wall", stage: "WARRANTY", sales: S.b, source: "HOME_SHOW", budget: [40000, 55000], age: 260, description: "Entry walls, walk, planting.",
      sections: [{ name: "Walls", asm: [["Segmental retaining wall", { length: 45, height: 2.5 }]] }, { name: "Walk", asm: [["Paver patio", { area: 220, edge: 110, pattern: 1.25 }]] }, { name: "Planting", asm: [["Planting bed", { area: 400, edge: 60 }]] }] },
    { client: "Greg Halvorsen", email: "ghalvorsen@example.com", phone: "555-0114", street: "990 Lake St", city: "Mound", name: "Lakeshore steps & planting", jobType: "Planting", stage: "ARCHIVED", sales: S.a, source: "PHONE", budget: [18000, 25000], age: 500, description: "Natural stone steps to shore, native planting.",
      sections: [{ name: "Planting", asm: [["Planting bed", { area: 800, edge: 0, perennials: 150, grasses: 30 }]] }, { name: "Steps", items: [["ST-TREAD", 36], ["LB-MASON", 40], ["EQ-MINI", 2]] }] },
  ];

  const clients: Record<string, { id: string }> = {};
  for (const [i, j] of JOBS.entries()) {
    const client = clients[j.client] ?? (clients[j.client] = await db.client.create({ data: { orgId: org.id, name: j.client, email: j.email, phone: j.phone } }));
    const property = await db.property.create({ data: { clientId: client.id, street: j.street, city: j.city, state: "MN", zip: `55${300 + i}`, label: j.city === "Nisswa" ? "Lake cabin" : "Home" } });
    const creator = { id: j.sales, orgId: org.id };
    const job = await createJob(db, creator, {
      name: j.name, jobType: j.jobType, clientId: client.id, propertyId: property.id, salespersonId: j.sales,
      designerId: ["LEAD", "SITE_VISIT"].includes(j.stage) ? null : designer.id, source: j.source,
      budgetLowCents: j.budget[0] * 100, budgetHighCents: j.budget[1] * 100, description: j.description,
      desiredTiming: "This season", decisionMakerPresent: true, inServiceArea: true,
    });
    await db.job.update({ where: { id: job.id }, data: { createdAt: days(j.age) } });
    await db.jobStageEvent.updateMany({ where: { jobId: job.id }, data: { at: days(j.age) } });

    // walk the lifecycle
    const target = j.stage === "LOST" ? "PROPOSAL_SENT" : j.stage;
    const steps = PATH.slice(1, PATH.indexOf(target) + 1);
    const actorFor = (s: Stage) => (["CONTRACTED", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE", "CLOSED", "WARRANTY", "ARCHIVED"].includes(s) ? pm.id : s === "ESTIMATE" ? estimator.id : s === "FINAL_INVOICE" ? owner.id : j.sales);
    const totalSteps = steps.length + (j.stage === "LOST" ? 1 : 0);
    for (const [k, s] of steps.entries()) {
      await transitionJob(db, { id: actorFor(s), orgId: org.id }, job.id, s, { at: days(Math.max(0, j.age - Math.round(((k + 1) * j.age) / (totalSteps + 1)))) });
    }
    if (j.stage === "LOST") await transitionJob(db, { id: j.sales, orgId: org.id }, job.id, "LOST", { lostReason: "PRICE", reason: "Went with a lower bid; HOA delay pushed timing too.", at: days(10) });

    // estimate
    if (j.sections) {
      const est = await db.estimate.create({ data: { jobId: job.id, name: "Estimate v1", isPrimary: true, status: PATH.indexOf(target) >= PATH.indexOf("PROPOSAL_SENT") ? "LOCKED" : "DRAFT", lockedAt: PATH.indexOf(target) >= PATH.indexOf("PROPOSAL_SENT") ? days(Math.round(j.age / 2)) : null } });
      const optId: Record<string, string> = {};
      for (const [k, o] of (j.options ?? []).entries()) optId[o.key] = (await db.estimateOption.create({ data: { estimateId: est.id, name: o.name, kind: o.kind, groupKey: o.group ?? null, sort: k } })).id;
      const ctx = { orgId: org.id, actorId: estimator.id, jobId: job.id };
      for (const [k, s] of j.sections.entries()) {
        const sec = await db.estimateSection.create({ data: { estimateId: est.id, name: s.name, optionId: s.option ? optId[s.option] : null, sort: k } });
        let n = 0;
        for (const [name, inputs] of s.asm ?? []) await addAssemblyLine(db, ctx, sec.id, asmId[name], inputs, n++);
        for (const [sku, q] of s.items ?? []) await addItemLine(db, ctx, sec.id, itemId[sku], q, n++);
      }
    }

    // guest grant: freelance designer on the design-stage job only
    if (j.stage === "DESIGN") {
      await db.guestGrant.create({ data: { userId: freelancer.id, jobId: job.id, scopes: ["VIEW_SCOPE", "UPLOAD_FILES", "COMMENT"] } });
      await db.comment.create({ data: { jobId: job.id, authorId: freelancer.id, body: "Uploaded concept A with two wall alignments. Lower terrace stays out of the shoreline buffer." } });
    }
  }
  const counts = { items: await db.catalogItem.count(), assemblies: await db.assembly.count(), jobs: await db.job.count(), lines: await db.estimateLine.count() };
  console.log("Seeded", counts);
}

main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
