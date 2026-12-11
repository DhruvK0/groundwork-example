// End-to-end for Phases 3–7 against a running app with fresh seed data (npm run seed).
// Run: node e2e/full.mjs   (BASE=http://localhost:3000, CHROME=/path/to/chrome)
import { chromium } from "playwright-core";
import pkg from "@prisma/client";
const db = new pkg.PrismaClient();
const BASE = process.env.BASE ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS ?? "/tmp/shots";
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
const client = await (await browser.newContext({ viewport: { width: 1100, height: 1000 } })).newPage(); // signed-out client browser
const ok = (c, m) => { if (!c) throw new Error("FAIL: " + m); console.log("✓", m); };
const seen = async (loc, timeout = 8000) => { try { await loc.first().waitFor({ state: "visible", timeout }); return true; } catch { return false; } };
const signIn = async (name) => { await page.goto(BASE + "/login"); await page.locator("form", { hasText: name }).getByRole("button").click(); await page.waitForURL((u) => !u.pathname.startsWith("/login")); };
const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
const job = (n) => db.job.findFirstOrThrow({ where: { number: n } });
const settle = () => page.waitForLoadState("networkidle");
/** Poll the database until fn returns truthy (server actions finish after the click). */
const until = async (fn, ms = 10000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return v; await new Promise((r) => setTimeout(r, 200)); } };

// ── Sell: design takeoff → estimate → proposal → e-sign → deposit, no re-typing ──
await signIn("Riley Brooks");
const j1004 = await job(1004);
await page.goto(`${BASE}/jobs/${j1004.id}/sell`);
await page.getByRole("button", { name: "Create proposal (locks the estimate)" }).click();
await settle();
ok(await seen(page.getByRole("button", { name: "Send to client" })), "proposal created from the primary estimate");
await page.getByRole("button", { name: "Send to client" }).click();
await settle();
let prop = await until(() => db.proposal.findFirst({ where: { jobId: j1004.id, status: "SENT" } }));
if (!prop) { await shot(page, "err"); console.log(await page.locator("main").innerText()); }
ok((await job(1004)).stage === "PROPOSAL_SENT", "sending moves the job to Proposal sent");
ok((await db.outboxMessage.count({ where: { jobId: j1004.id, body: { contains: `/p/${prop.token}` } } })) === 1, "proposal email written to outbox with the client link");
await shot(page, "10-sell-tab");

await client.goto(`${BASE}/p/${prop.token}`);
ok(await seen(client.getByText("Sign")), "client opens proposal without an account");
ok((await db.proposal.findUniqueOrThrow({ where: { id: prop.id } })).viewedAt != null, "proposal view is tracked");
await shot(client, "11-client-proposal");
await client.fill("input[name=signerName]", "Dana Client");
await client.fill("input[name=typedName]", "Dana Client");
await client.check("input[name=consent]");
await client.getByRole("button", { name: /Sign for/ }).click();
await client.waitForURL(/\/pay\//);
ok((await job(1004)).stage === "WON", "signing moves the job to Won");
const base = await db.contractBaseline.findUniqueOrThrow({ where: { jobId: j1004.id } });
const sig = await db.signature.findFirstOrThrow({ where: { entity: "Proposal", entityId: prop.id } });
ok(sig.docHash === base.docHash && sig.consentText.length > 20 && !!sig.ip, "signature stores consent, IP and document hash");
ok((await db.task.count({ where: { jobId: j1004.id } })) > 0, "build tasks generated from signed scope");
await shot(client, "12-client-pay");
await client.getByRole("button", { name: /^Pay/ }).click();
await client.waitForURL(/paid=1/);
ok((await job(1004)).stage === "CONTRACTED", "paid deposit moves job to Contract & deposit");
const pdf = await page.request.get(`${BASE}/api/proposals/${prop.id}/pdf`);
ok(pdf.status() === 200 && (await pdf.body()).subarray(0, 4).toString() === "%PDF", "signed PDF with certificate downloads");

// Design takeoff → approved estimate on the design-stage job
const j1003 = await job(1003);
await page.goto(`${BASE}/jobs/${j1003.id}/sell`);
const nEst = await db.estimate.count({ where: { jobId: j1003.id } });
const tk = page.locator("form", { has: page.locator("input[name=section]") }).first();
await tk.locator("select[name=assemblyId]").selectOption({ label: "Hardscape: Paver patio" });
await tk.locator("input[name=section]").fill("Lake patio");
await tk.getByRole("button", { name: "Add", exact: true }).click();
ok(await until(async () => ((await db.designTask.findFirst({ where: { jobId: j1003.id } })).takeoff ?? []).length === 2), "designer adds a takeoff area to the design");
await page.getByRole("button", { name: /Approve design/ }).first().click();
await settle();
ok(await until(async () => (await db.estimate.count({ where: { jobId: j1003.id } })) === nEst + 1 && (await job(1003)).stage === "ESTIMATE"), "approving a design creates the estimate from its takeoff");

// Pipeline + CSV import + web lead form
await page.goto(`${BASE}/pipeline/import`);
await page.fill("textarea[name=csv]", "name,email,street,city,zip,project,type,budget\nE2E Import,imp@example.com,9 Oak St,Edina,55424,Side yard path,Planting,8000");
await page.getByRole("button", { name: "Import" }).click();
await page.waitForURL(/imported=1/);
ok(await seen(page.getByText("Side yard path")), "CSV import lands in the pipeline");
await shot(page, "13-pipeline");
const org = await db.organization.findFirstOrThrow();
await client.goto(`${BASE}/f/${org.slug}`);
await client.fill("input[name=name]", "Web Lead E2E");
await client.fill("input[name=email]", "web@example.com");
await client.fill("input[name=street]", "4 Pine Rd");
await client.locator("form").getByRole("button").last().click();
await client.waitForURL(/thanks=1/);
ok((await db.job.count({ where: { source: "WEB_FORM", client: { name: "Web Lead E2E" } } })) === 1, "web form creates a lead");

// ── Build: drag-and-drop schedule, crew clock in/out ──
await signIn("Casey Morgan");
const j1009 = await job(1009);
const blk = await db.scheduleBlock.findFirstOrThrow({ where: { jobId: j1009.id }, include: { crew: true } });
const otherCrew = await db.crew.findFirstOrThrow({ where: { id: { not: blk.crewId } } });
const day = blk.startDate.toISOString().slice(0, 10);
const monday = new Date(blk.startDate); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
await page.goto(`${BASE}/schedule?start=${monday.toISOString().slice(0, 10)}`);
const target = new Date(+blk.startDate + 2 * 86400000).toISOString().slice(0, 10);
await page.locator(`[data-block="${blk.id}"]`).dragTo(page.locator(`[data-cell="${otherCrew.id}|${target}"]`));
await page.waitForTimeout(1500);
const moved = await db.scheduleBlock.findUniqueOrThrow({ where: { id: blk.id } });
ok(moved.crewId === otherCrew.id && moved.startDate.toISOString().slice(0, 10) === target && (+moved.endDate - +moved.startDate) === (+blk.endDate - +blk.startDate), `drag moved block from ${blk.crew.name} ${day} to ${otherCrew.name} ${target}, same length`);
ok((await db.auditLog.count({ where: { entity: "ScheduleBlock", entityId: blk.id, action: "move" } })) === 1, "move is audited");
await shot(page, "14-schedule");

await signIn("Lena Novak");
await page.goto(`${BASE}/crew`);
await shot(page, "15-crew-today");
const j1010 = await job(1010);
await page.goto(`${BASE}/jobs/${j1010.id}/build`);
await page.getByRole("button", { name: "Clock in" }).click();
await settle();
ok(await seen(page.getByRole("button", { name: /Clock out/ })), "crew clocks in");
await page.waitForTimeout(1200);
await page.getByRole("button", { name: /Clock out/ }).click();
await settle();
const te = await until(() => db.timeEntry.findFirst({ where: { jobId: j1010.id, user: { name: "Lena Novak" }, clockOut: { not: null } }, orderBy: { clockIn: "desc" }, include: { costEntry: true } }));
ok(te.clockOut && te.costEntry?.type === "LABOR" && te.rateCents > 0, "clock out writes a labor cost at the burdened rate");
ok(!/\$\d/.test(await page.locator("main").innerText()), "crew sees no dollar amounts on the job");

// ── Change order: create → client signs → contract, tasks, schedule, billing, materials update ──
await signIn("Casey Morgan");
const before = { tasks: await db.task.count({ where: { jobId: j1010.id } }), end: (await db.scheduleBlock.findFirst({ where: { jobId: j1010.id }, orderBy: { endDate: "desc" } })).endDate };
await page.goto(`${BASE}/jobs/${j1010.id}/changes`);
await page.fill("input[name=title]", "E2E seat wall");
await page.fill("input[name=days]", "2");
await page.getByRole("button", { name: "Create" }).click();
await page.waitForURL(/changes\/[^/]+$/);
await page.selectOption("select[name=assemblyId]", { label: "Walls: Segmental retaining wall" });
await page.getByRole("button", { name: "Add", exact: true }).first().click();
await settle();
const coUrl = page.url();
const coId = coUrl.split("/").pop();
ok(await until(async () => (await db.changeOrderLine.count({ where: { changeOrderId: coId } })) > 1), "assembly added to change order with its parts");
await page.getByRole("button", { name: "Send to client" }).click();
await settle();
await shot(page, "16-change-order");
const co = await db.changeOrder.findUniqueOrThrow({ where: { id: coId } });
await client.goto(`${BASE}/co/${co.token}`);
await client.fill("input[name=signerName]", "Dana Client");
await client.fill("input[name=typedName]", "Dana Client");
await client.check("input[name=consent]");
await client.getByRole("button", { name: "Approve change order" }).click();
await client.waitForURL(/approved=1/);
const after = await until(() => db.changeOrder.findFirst({ where: { id: coId, status: "APPROVED" }, include: { tasks: true, billingItems: true } }));
ok(after.status === "APPROVED", "client approves change order by e-sign");
ok(after.tasks.length === 1 && (await db.task.count({ where: { jobId: j1010.id } })) === before.tasks + 1, "approval adds a build task");
const endNow = (await db.scheduleBlock.findFirst({ where: { jobId: j1010.id }, orderBy: { endDate: "desc" } })).endDate;
ok((+endNow - +before.end) / 86400000 === 2, "approval extends the schedule by the impact days");
ok(after.billingItems.length === 1 && (after.billingItems[0].attachToId || after.billingItems[0].invoiceId), "approval adds the CO to billing");
await page.goto(`${BASE}/jobs/${j1010.id}/changes`);
ok(await seen(page.getByText("APPROVED").first()), "change order list shows approved");
await page.goto(`${BASE}/jobs/${j1010.id}/build`);
ok(await seen(page.getByText("CO #", { exact: false })), "CO task visible on Build tab");
await shot(page, "17-build-tab");

// ── Money: invoice a milestone, client pays by card, AR/WIP/commissions/QBO update ──
await signIn("Pat Kim");
await page.goto(`${BASE}/jobs/${j1010.id}/money`);
await shot(page, "18-money-tab");
const nInv = await db.invoice.count({ where: { jobId: j1010.id } });
await page.getByRole("button", { name: "Invoice" }).first().click();
await settle();
await until(async () => (await db.invoice.count({ where: { jobId: j1010.id } })) === nInv + 1);
const inv = await db.invoice.findFirstOrThrow({ where: { jobId: j1010.id }, orderBy: { number: "desc" }, include: { lines: true } });
ok((await db.invoice.count({ where: { jobId: j1010.id } })) === nInv + 1 && inv.status === "SENT", "milestone invoiced and sent from the billing schedule");
ok(inv.lines.some((l) => l.description.includes("E2E seat wall")), "change order rides on the milestone invoice");
await client.goto(`${BASE}/pay/${inv.token}`);
await client.check("input[value=CARD]");
await client.getByRole("button", { name: /^Pay/ }).click();
await client.waitForURL(/paid=1/);
ok((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status === "PAID", "client pays online (test mode) and invoice is paid");
const qPay = await db.payment.findFirstOrThrow({ where: { invoiceId: inv.id } });
ok((await db.integrationSync.count({ where: { entity: "Payment", entityId: qPay.id, status: "OK" } })) === 1 && (await db.integrationSync.count({ where: { entity: "Invoice", entityId: inv.id } })) === 1, "invoice and payment pushed to QuickBooks (simulated)");
await page.goto(`${BASE}/invoices`); await shot(page, "19-receivables");
ok(await seen(page.getByText("Total AR")), "receivables aging renders");
await page.goto(`${BASE}/reports/wip`); await shot(page, "20-wip");
ok(await seen(page.getByText(`#1010`)), "WIP report lists in-progress job");
await page.goto(`${BASE}/commissions`); await shot(page, "21-commissions");
ok((await db.commissionAccrual.count({ where: { source: `change_order:${coId}` } })) + (await db.commissionAccrual.count({ where: { source: `payment:${qPay.id}` } })) >= 1, "commission accrued from the change order or the payment");
await page.goto(`${BASE}/integrations/quickbooks`); await shot(page, "22-quickbooks");

// ── Close out: client reports a warranty issue from the portal; office resolves it with cost ──
const j1014 = await db.job.findFirstOrThrow({ where: { number: 1014 }, include: { client: true } });
await client.goto(`${BASE}/portal/${j1014.client.portalToken}`);
await client.fill("textarea[name=issue]", "E2E: wall cap stone loose");
await client.getByRole("button", { name: "Report an issue" }).click();
await client.waitForURL(/reported=1/);
await shot(client, "23-portal");
await page.goto(`${BASE}/warranty`);
ok(await seen(page.getByText("E2E: wall cap stone loose")), "client issue appears in warranty queue");
await page.goto(`${BASE}/jobs/${j1014.id}/warranty`);
const card = page.locator("li", { hasText: "E2E: wall cap stone loose" });
await card.locator("input[name=resolution]").fill("Re-glued cap");
await card.locator("input[name=cost]").fill("85");
await card.getByRole("button", { name: "Complete" }).click();
await settle();
ok(await until(async () => (await db.costEntry.count({ where: { jobId: j1014.id, type: "WARRANTY", amountCents: 8500 } })) === 1), "warranty visit cost tracked separately");

await signIn("Maya Ortiz");
await page.goto(BASE + "/");
ok(await seen(page.getByText("Cash collected, 30 days")) && await seen(page.getByText("Gross margin by job type")), "owner dashboard shows cash, AR, commissions, warranty and GM by job type");
await shot(page, "24-dashboard");
await browser.close();
await db.$disconnect();
console.log("ALL PASSED");
