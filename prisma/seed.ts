import { PrismaClient, Prisma } from "@prisma/client";
import { ITEMS, VENDORS, ASSEMBLIES, MAT_MARKUP } from "./seed-data";
import { UNIVERSAL_UNITS, UNIVERSAL_CONVERSIONS } from "../src/lib/units";
import { createJob, transitionJob, addAssemblyLine, addItemLine, costPerEstUnit } from "../src/lib/services";
import "../src/lib/closeout";
import { reportIssue, completeWarrantyVisit } from "../src/lib/closeout";
import { createProposal, sendProposal, signProposal, afterPayment } from "../src/lib/sell";
import { billingItemAmounts, invoiceBillingItem, recordPayment, invoiceBalance } from "../src/lib/billing";
import { scheduleBlock, createPurchaseOrders, receivePurchaseOrder, recordReceipt, addDays, dayOnly } from "../src/lib/build";
import { createChangeOrder, coAddAssembly, coAddItem, sendChangeOrder, approveChangeOrder, coRemoveBaselineLine } from "../src/lib/changeorders";
import type { Stage } from "../src/lib/lifecycle";

const db = new PrismaClient();
const D = (n: number) => new Prisma.Decimal(n);
const days = (n: number) => new Date(Date.now() - n * 86400000);

async function reset() {
  const tables = await db.$queryRawUnsafe<{ tablename: string }[]>(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`);
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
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
  // 3 crews, each a lead + 2 members, with burdened hourly rates
  const crewDefs = [
    { name: "Hardscape crew", color: "#b86b3d", people: [["Diego Ramirez", "diego", "Hardscape crew lead", 5800], ["Marco Silva", "marco", "Hardscape installer", 4600], ["Jesse Park", "jesse", "Hardscape installer", 4400]] },
    { name: "Planting crew", color: "#4b6b3c", people: [["Tom Becker", "tom", "Planting crew lead", 5200], ["Ava Lund", "ava", "Landscape installer", 4200], ["Noah Reyes", "noah", "Landscape installer", 4100]] },
    { name: "Irrigation & lighting", color: "#2f6f8f", people: [["Lena Novak", "lena", "Irrigation & lighting lead", 5600], ["Omar Haddad", "omar", "Irrigation tech", 4800], ["Kai Thompson", "kai", "Lighting tech", 4700]] },
  ] as const;
  const crews: { id: string; name: string; members: string[] }[] = [];
  for (const c of crewDefs) {
    const crew = await db.crew.create({ data: { orgId: org.id, name: c.name, color: c.color, hoursPerWeek: 120 } });
    const members: string[] = [];
    for (const [k, [name, handle, title, rate]] of c.people.entries()) {
      const u = await db.user.create({ data: { orgId: org.id, name, email: `${handle}@cedarstone.example`, role: "CREW", title, burdenedRateCents: rate } });
      await db.crewMember.create({ data: { crewId: crew.id, userId: u.id, isLead: k === 0 } });
      members.push(u.id);
    }
    crews.push({ id: crew.id, name: c.name, members });
  }
  await db.user.update({ where: { id: pm.id }, data: { burdenedRateCents: 6600 } });
  // commission rules: Jordan 5% of price on signing (min 30% margin); Sam 12% of gross profit on collection
  await db.commissionRule.create({ data: { userId: sales1.id, basis: "PRICE", rateBps: 500, minMarginBps: 3000, trigger: "ON_SIGNING" } });
  await db.commissionRule.create({ data: { userId: sales2.id, basis: "GROSS_PROFIT", rateBps: 1200, trigger: "ON_COLLECTION" } });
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

    // ── walk the lifecycle through the real services ──
    const idx = (st: Stage) => PATH.indexOf(st);
    const target: Stage = j.stage === "LOST" ? "PROPOSAL_SENT" : j.stage;
    const T = idx(target);
    // timeline: evenly spaced dates from creation to (almost) now
    const nSteps = Math.max(1, T + (j.stage === "LOST" ? 1 : 0) + 1);
    const when = (k: number) => days(Math.max(0, j.age - (k * j.age) / nSteps));
    const A = (id: string) => ({ id, orgId: org.id });
    const pre: Stage[] = j.sections ? ["SITE_VISIT", "DESIGN", "ESTIMATE"] : ["SITE_VISIT", "DESIGN"];
    for (const [k, st] of pre.entries()) if (idx(st) <= T) await transitionJob(db, A(st === "ESTIMATE" ? estimator.id : j.sales), job.id, st, { at: when(k + 1) });
    if (idx(target) >= idx("SITE_VISIT")) {
      await db.siteVisit.create({ data: { jobId: job.id, assignedToId: j.sales, scheduledAt: when(1), completedAt: idx(target) > idx("SITE_VISIT") ? when(1) : null, checklist: { access: true, utilities: true, drainage: idx(target) > 1, grades: true, sun: true, hoa: false }, measurements: [{ label: "Main area", value: 400, unit: "sqft" }, { label: "Slope", value: 6, unit: "%" }], clientWishes: j.description, budgetNotes: `Budget ${j.budget[0]}–${j.budget[1]}` } });
    }
    if (idx(target) >= idx("DESIGN")) {
      const wall = await db.assembly.findFirst({ where: { orgId: org.id, name: "Segmental retaining wall" }, include: { inputs: true } });
      const takeoff = target === "DESIGN" && wall ? [{ section: "Upper terrace wall", assemblyId: wall.id, inputs: Object.fromEntries(wall.inputs.map((i) => [i.key, Number(i.defaultValue)])) }] : undefined;
      await db.designTask.create({ data: { jobId: job.id, title: "Master plan", brief: j.description, assigneeId: designer.id, takeoff, status: idx(target) > idx("DESIGN") ? "APPROVED" : "CONCEPT", approvedAt: idx(target) > idx("DESIGN") ? when(3) : null, dueAt: addDays(when(2), 14) } });
    }
    if (idx(target) <= idx("ESTIMATE") && j.stage !== "LOST") await db.followUp.create({ data: { jobId: job.id, ownerId: j.sales, dueAt: addDays(new Date(), j.age % 2 ? -2 : 3), note: idx(target) === idx("ESTIMATE") ? "Walk client through estimate" : "Confirm site visit time" } });

    let estId: string | null = null;
    if (j.sections) {
      const est = await db.estimate.create({ data: { jobId: job.id, name: "Estimate v1", isPrimary: true } });
      estId = est.id;
      const optId: Record<string, string> = {};
      for (const [k, o] of (j.options ?? []).entries()) optId[o.key] = (await db.estimateOption.create({ data: { estimateId: est.id, name: o.name, kind: o.kind, groupKey: o.group ?? null, sort: k } })).id;
      const ctx = { orgId: org.id, actorId: estimator.id, jobId: job.id };
      for (const [k, sct] of j.sections.entries()) {
        const sec = await db.estimateSection.create({ data: { estimateId: est.id, name: sct.name, optionId: sct.option ? optId[sct.option] : null, sort: k, scopeNote: `${sct.name}: complete installation per approved plan.` } });
        let n = 0;
        for (const [name, inputs] of sct.asm ?? []) await addAssemblyLine(db, ctx, sec.id, asmId[name], inputs, n++);
        for (const [sku, q] of sct.items ?? []) await addItemLine(db, ctx, sec.id, itemId[sku], q, n++);
      }
    }
    if (estId && T >= idx("PROPOSAL_SENT")) {
      const prop = await db.$transaction((tx) => createProposal(tx, A(j.sales), estId!, { intro: `Thank you for the chance to design and build your ${j.jobType.toLowerCase()} project.` }));
      await db.$transaction((tx) => sendProposal(tx, A(j.sales), prop.id, when(4)));
      if (j.stage === "LOST") await transitionJob(db, A(j.sales), job.id, "LOST", { lostReason: "PRICE", reason: "Went with a lower bid; HOA delay pushed timing too.", at: when(5) });
      if (T >= idx("WON")) {
        const opts = j.options?.filter((o) => o.kind === "ADD_ON").map((o) => o.key) ?? [];
        const optRows = await db.estimateOption.findMany({ where: { estimateId: estId } });
        const sel = optRows.filter((o) => opts.some((k) => o.name.toLowerCase().includes(k))).map((o) => o.id);
        const { depositInvoice } = await db.$transaction((tx) => signProposal(tx, prop.token, sel, { signerName: j.client, signerEmail: j.email, method: "TYPED", typedName: j.client, consent: true, ip: "203.0.113.10", userAgent: "seed", at: when(5) }), { timeout: 30000 });
        if (T >= idx("CONTRACTED") && depositInvoice) {
          await db.$transaction(async (tx) => {
            const p = await recordPayment(tx, A(owner.id), depositInvoice.id, { amountCents: depositInvoice.totalCents, method: i % 2 ? "ACH" : "CARD", reference: "seed", testMode: true, at: when(6) });
            await afterPayment(tx, p.invoiceId, when(6));
          }, { timeout: 30000 });
        }
      }
    }
    // build phase
    if (T >= idx("SCHEDULED")) {
      const crewFor = (title: string) => /plant|lawn|garden|restoration/i.test(title) ? crews[1] : /irrig|light/i.test(title) ? crews[2] : crews[0];
      const tasks = await db.task.findMany({ where: { jobId: job.id }, orderBy: { sort: "asc" } });
      let start = dayOnly(T >= idx("IN_PROGRESS") ? when(7) : addDays(new Date(), 5 + i));
      await db.$transaction(async (tx) => {
        for (const t of tasks) {
          const len = Math.max(1, Math.ceil(Number(t.estimatedHours) / 24)); // 3 people × 8h
          await scheduleBlock(tx, A(pm.id), { jobId: job.id, crewId: crewFor(t.title).id, startDate: start, endDate: addDays(start, len - 1), taskId: t.id });
          start = addDays(start, len);
        }
      });
      await transitionJob(db, A(pm.id), job.id, "SCHEDULED", { at: when(7) });
    }
    if (T >= idx("IN_PROGRESS")) {
      await transitionJob(db, A(pm.id), job.id, "IN_PROGRESS", { at: when(8) });
      await db.$transaction(async (tx) => {
        const { items } = await billingItemAmounts(tx, job.id);
        const m = items.find((x) => x.trigger === "IN_PROGRESS" && !x.invoiceId);
        if (m) { const inv = await invoiceBillingItem(tx, A(owner.id), m.id, { send: true, at: when(8) }); if (T >= idx("SUBSTANTIALLY_COMPLETE")) await recordPayment(tx, A(owner.id), inv.id, { amountCents: inv.totalCents, method: "CHECK", reference: `#${1200 + i}`, at: addDays(when(8), 9) }); }
        await createPurchaseOrders(tx, A(pm.id), job.id);
        const pos = await tx.purchaseOrder.findMany({ where: { jobId: job.id } });
        const variance = [1.04, 0.97, 1.12, 0.99, 1.02][i % 5];
        for (const po of pos) {
          const lines = await tx.purchaseOrderLine.findMany({ where: { poId: po.id } });
          const amt = Math.round(lines.reduce((a, l) => a + Number(l.quantity) * l.unitCostCents, 0) * variance);
          await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: "ORDERED", orderedAt: when(7) } });
          await receivePurchaseOrder(tx, A(pm.id), po.id, { amountCents: amt, at: when(8) });
        }
        // equipment rental & subs as receipts
        const eq = (await tx.contractBaseline.findUniqueOrThrow({ where: { jobId: job.id } }));
        const snap = eq.snapshot as unknown as { sections: { lines: { type: string; quantity: number; unitCostCents: number; wasteBps: number }[] }[] };
        const eqCost = snap.sections.flatMap((x) => x.lines).filter((l) => l.type === "EQUIPMENT").reduce((a, l) => a + l.quantity * (1 + l.wasteBps / 10000) * l.unitCostCents, 0);
        if (eqCost > 0) await recordReceipt(tx, A(pm.id), { jobId: job.id, vendorId: vendorId.rent, amountCents: Math.round(eqCost * variance), description: "Equipment rental & disposal", at: when(8), type: "EQUIPMENT" });
        const subCost = snap.sections.flatMap((x) => x.lines).filter((l) => l.type === "SUB").reduce((a, l) => a + l.quantity * l.unitCostCents, 0);
        if (subCost > 0) await recordReceipt(tx, A(pm.id), { jobId: job.id, amountCents: Math.round(subCost), description: "Subcontractor invoices (gas, electric)", at: when(9), type: "SUB" });
      }, { timeout: 60000 });
      // time entries: % of estimated hours done by stage, with a per-job productivity factor
      const done = T >= idx("FINAL_INVOICE") ? 1 : T >= idx("SUBSTANTIALLY_COMPLETE") ? 0.96 : 0.5;
      const productivity = [1.08, 0.94, 1.18, 1.0, 0.97][i % 5];
      const blocks = await db.scheduleBlock.findMany({ where: { jobId: job.id }, include: { task: true, crew: { include: { members: true } } }, orderBy: { startDate: "asc" } });
      for (const b of blocks) {
        let hours = Number(b.task?.estimatedHours ?? 0) * done * productivity;
        let day = dayOnly(b.startDate);
        while (hours > 0.25) {
          for (const mem of b.crew.members) {
            const h = Math.min(8, hours / b.crew.members.length + 0.0001);
            const inAt = new Date(+day + 7 * 3600000);
            const u = await db.user.findUniqueOrThrow({ where: { id: mem.userId } });
            const te = await db.timeEntry.create({ data: { jobId: job.id, userId: mem.userId, taskId: b.taskId, clockIn: inAt, clockOut: new Date(+inAt + h * 3600000), rateCents: u.burdenedRateCents! } });
            await db.costEntry.create({ data: { jobId: job.id, type: "LABOR", amountCents: Math.round(h * u.burdenedRateCents!), date: te.clockOut!, description: `${u.name}: ${h.toFixed(2)} h`, taskId: b.taskId, timeEntryId: te.id } });
          }
          hours -= Math.min(8 * b.crew.members.length, hours);
          await db.dailyLog.create({ data: { jobId: job.id, authorId: b.crew.members[0].userId, crewId: b.crewId, date: day, weather: ["Sunny, 68°F", "Overcast, 55°F", "Light rain AM, 61°F"][+day % 3], notes: `${b.task?.title ?? "Work"}: progress on schedule.`, crewSize: b.crew.members.length } });
          day = addDays(day, 1);
          if (+day > Date.now()) break;
        }
        if (b.taskId && done >= 0.96) await db.task.update({ where: { id: b.taskId }, data: { status: "DONE" } });
        else if (b.taskId) await db.task.update({ where: { id: b.taskId }, data: { status: "IN_PROGRESS" } });
      }
      // change orders on the in-progress job: one approved (adds lighting), one sent and waiting
      if (j.stage === "IN_PROGRESS") {
        const co1 = await db.$transaction(async (tx) => {
          const co = await createChangeOrder(tx, A(pm.id), job.id, { title: "Add path lighting along terrace", reason: "Client request at walkthrough", scheduleImpactDays: 2 });
          await coAddAssembly(tx, co.id, asmId["Low-voltage lighting"], { path: 6, up: 2 }, "Lighting");
          await sendChangeOrder(tx, A(pm.id), co.id);
          return co;
        });
        await db.$transaction((tx) => approveChangeOrder(tx, co1.id, { signature: { signerName: j.client, method: "TYPED", typedName: j.client, consent: true, ip: "203.0.113.10", userAgent: "seed" } }), { timeout: 30000 });
        await db.$transaction(async (tx) => {
          const co = await createChangeOrder(tx, A(pm.id), job.id, { title: "Swap 6 perennials for 2 ornamental trees", reason: "Client wants more height", scheduleImpactDays: 0 });
          await coAddItem(tx, co.id, itemId["PL-ORN"], 2, "Gardens");
          await coAddItem(tx, co.id, itemId["LB-LAND"], 3, "Gardens");
          const b = await tx.contractBaseline.findUniqueOrThrow({ where: { jobId: job.id } });
          const per = (b.snapshot as unknown as { sections: { lines: { id: string; itemId: string | null }[] }[] }).sections.flatMap((x) => x.lines).find((l) => l.itemId === itemId["PL-PER"]);
          if (per) await coRemoveBaselineLine(tx, co.id, per.id, 6 / 120);
          await sendChangeOrder(tx, A(pm.id), co.id);
        });
      }
    }
    if (T >= idx("SUBSTANTIALLY_COMPLETE")) {
      await transitionJob(db, A(pm.id), job.id, "SUBSTANTIALLY_COMPLETE", { at: when(9) });
      await db.$transaction(async (tx) => {
        const { items } = await billingItemAmounts(tx, job.id);
        const m = items.find((x) => x.trigger === "SUBSTANTIALLY_COMPLETE" && !x.invoiceId);
        if (m) { const inv = await invoiceBillingItem(tx, A(owner.id), m.id, { send: true, at: when(9) }); if (T >= idx("CLOSED")) await recordPayment(tx, A(owner.id), inv.id, { amountCents: inv.totalCents, method: "ACH", at: addDays(when(9), 6) }); }
      });
    }
    if (T >= idx("FINAL_INVOICE")) {
      await transitionJob(db, A(owner.id), job.id, "FINAL_INVOICE", { at: when(10) });
      await db.$transaction(async (tx) => {
        const { items } = await billingItemAmounts(tx, job.id);
        const f = items.find((x) => x.kind === "FINAL" && !x.invoiceId);
        if (f) { const inv = await invoiceBillingItem(tx, A(owner.id), f.id, { send: true, at: when(10) }); if (T >= idx("CLOSED")) { const { balance } = await invoiceBalance(tx, inv.id); await recordPayment(tx, A(owner.id), inv.id, { amountCents: balance, method: "CHECK", reference: `#${1300 + i}`, at: addDays(when(10), 5) }); } }
      });
    }
    for (const st of ["CLOSED", "WARRANTY", "ARCHIVED"] as Stage[]) if (T >= idx(st)) await transitionJob(db, A(pm.id), job.id, st, { at: when(idx(st) - 1) });
    if (j.stage === "WARRANTY") {
      const v = await db.$transaction((tx) => reportIssue(tx, job.id, "Two wall caps have come loose near the steps.", j.client));
      await db.$transaction((tx) => completeWarrantyVisit(tx, A(pm.id), v.id, "Re-glued caps with masonry adhesive.", 18000, days(3)));
    }

    // guest grant: freelance designer on the design-stage job only
    if (j.stage === "DESIGN") {
      await db.guestGrant.create({ data: { userId: freelancer.id, jobId: job.id, scopes: ["VIEW_SCOPE", "UPLOAD_FILES", "COMMENT"] } });
      await db.comment.create({ data: { jobId: job.id, authorId: freelancer.id, body: "Uploaded concept A with two wall alignments. Lower terrace stays out of the shoreline buffer." } });
    }
  }
  // a little history for the owner: paid one commission, one QBO simulated sync left for the demo
  const firstAccrual = await db.commissionAccrual.findFirst({ orderBy: { earnedAt: "asc" } });
  if (firstAccrual) await db.commissionAccrual.update({ where: { id: firstAccrual.id }, data: { paidAt: days(20) } });
  const counts = { items: await db.catalogItem.count(), assemblies: await db.assembly.count(), jobs: await db.job.count(), lines: await db.estimateLine.count(), invoices: await db.invoice.count(), payments: await db.payment.count(), timeEntries: await db.timeEntry.count(), cos: await db.changeOrder.count(), accruals: await db.commissionAccrual.count() };
  console.log("Seeded", counts);
}

main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
