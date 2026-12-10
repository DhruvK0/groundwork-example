// End-to-end smoke for Phases 1–2 against a running app (default http://localhost:3000).
// Run: node e2e/flow.mjs  (needs Chrome; set CHROME=/path)
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";
const BASE = process.env.BASE ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS ?? "/tmp/shots";
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const ok = (c, m) => { if (!c) throw new Error("FAIL: " + m); console.log("✓", m); };
const seen = async (loc) => { try { await loc.waitFor({ state: "visible", timeout: 8000 }); return true; } catch { return false; } };
const signIn = async (name) => { await page.goto(BASE + "/login"); await page.locator("form", { hasText: name }).getByRole("button").click(); await page.waitForURL((u) => !u.pathname.startsWith("/login")); };

// Owner: dashboard
await signIn("Maya Ortiz");
await page.screenshot({ path: `${SHOTS}/01-dashboard.png`, fullPage: true });
ok(await seen(page.getByText("Open pipeline")), "dashboard renders");

// Estimator creates client → lead → walks to estimate
await signIn("Riley Brooks");
await page.goto(BASE + "/clients/new");
const stamp = Date.now() % 100000;
await page.fill("input[name=name]", `E2E Client ${stamp}`);
await page.fill("input[name=email]", `e2e${stamp}@example.com`);
await page.fill("input[name=street]", "1 Test Way");
await page.fill("input[name=city]", "Minneapolis");
await page.click("text=Create client");
await page.waitForURL((u) => /\/clients\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/new"));
await page.click("text=New lead for this client");
await page.fill("input[name=name]", "E2E paver patio");
await page.fill("input[name=budgetLow]", "20000");
await page.fill("input[name=budgetHigh]", "30000");
await page.click("text=Create lead");
await page.waitForURL((u) => /\/jobs\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/new"));
const jobUrl = page.url();
ok(await seen(page.getByText("Lead", { exact: true }).first()), "lead created at Lead stage");

// illegal-ish: mark lost without reason is blocked by required select (client side). Try backward without reason via server.
await page.locator("form", { hasText: "→ Estimate" }).getByRole("button", { name: "Move" }).click();
await page.waitForLoadState("networkidle");
ok(await seen(page.getByText("Lead → Estimate")), "stage transition logged in history");

// estimate
await page.click("text=New estimate");
await page.waitForURL(/estimates\//);
const estUrl = page.url();
await page.selectOption("select[name=assemblyId]", { label: "Hardscape: Paver patio" });
await page.fill("input[name=in_area]", "400");
await page.fill("input[name=in_edge]", "60");
await page.getByRole("button", { name: "Add", exact: true }).first().click();
await page.waitForLoadState("networkidle");
ok(await seen(page.getByText("assembly").first()), "assembly line added");
// misc line
const misc = page.locator("form", { hasText: "Misc. line" });
await misc.locator("input[name=description]").fill("Remove old deck");
await misc.locator("input[name=unitCost]").fill("900");
await misc.getByRole("button", { name: "Add line" }).click();
await page.waitForLoadState("networkidle");
ok(await seen(page.getByText("Remove old deck")), "misc line added");
await page.screenshot({ path: `${SHOTS}/02-estimate-builder.png`, fullPage: true });

// low margin warning: set markup to 10% on all
await page.locator("form", { hasText: "Set markup on" }).locator("input[name=markup]").fill("10");
await page.locator("form", { hasText: "Set markup on" }).getByRole("button", { name: "Apply" }).click();
await page.waitForLoadState("networkidle");
ok(await seen(page.getByText("below target")), "target-margin warning shown");
await page.locator("form", { hasText: "Set markup on" }).locator("input[name=markup]").fill("80");
await page.locator("form", { hasText: "Set markup on" }).getByRole("button", { name: "Apply" }).click();
await page.waitForLoadState("networkidle");

// purchase list (acceptance test 2)
await page.goto(estUrl + "?tab=purchase");
const text = await page.locator("main").innerText();
ok(/3\/4" crushed base[\s\S]*?12\.5 ton/.test(text), "base rock: 400 sqft × 6in +20% → 12.5 ton");
ok(/Concrete sand[\s\S]*?2 ton/.test(text), "bedding sand → 2 ton");
ok(/paver 60mm[\s\S]*?4 pallet/.test(text), "pavers 432 sqft → 4 pallets");
ok(/Polymeric sand[\s\S]*?7 bag/.test(text), "poly sand → 7 bags");
await page.screenshot({ path: `${SHOTS}/03-purchase-list.png`, fullPage: true });

// lock estimate
await page.goto(estUrl);
await page.getByRole("button", { name: "Lock" }).click();
await page.waitForLoadState("networkidle");
ok(await seen(page.getByText("locked").first()), "estimate locked");

// Lost needs reason (server side validation): submit LOST with reason OTHER but no note
await page.goto(jobUrl);
const lost = page.locator("form", { hasText: "Mark lost" });
await lost.locator("select[name=lostReason]").selectOption("OTHER");
await lost.getByRole("button", { name: "Mark lost" }).click();
await page.waitForLoadState("networkidle");
ok(await seen(page.getByText("Describe why the job was lost.")), "lost with OTHER requires a note");

// Freelance designer (guest)
await signIn("Priya Natarajan");
await page.waitForURL((u) => u.pathname === "/jobs");
await seen(page.locator("tbody tr").first());
ok((await page.locator("tbody tr").count()) === 1, "guest sees exactly one job");
await page.locator("tbody a").first().click();
await page.waitForURL(/\/jobs\//);
const guestJob = page.url();
writeFileSync("/tmp/e2e-upload.txt", "concept B notes");
await page.setInputFiles("input[type=file]", "/tmp/e2e-upload.txt");
await page.click("text=Upload");
await page.waitForLoadState("networkidle");
ok(await seen(page.getByText("e2e-upload.txt").first()), "guest uploaded a file");
const body = await page.locator("main").innerText();
ok(!/\$\d/.test(body), "guest job page shows no dollar amounts");
await page.screenshot({ path: `${SHOTS}/04-guest-job.png`, fullPage: true });
const r = await page.goto(jobUrl);
ok(r.status() === 404, "guest cannot open another job");
const r2 = await page.goto(estUrl);
ok(r2.status() === 404, "guest cannot open another job's estimate");

// Owner sees audit trail of all that
await signIn("Maya Ortiz");
await page.goto(BASE + "/audit");
const audit = await page.locator("main").innerText();
ok(/EstimateLine bulk_markup|EstimateSection bulk_markup/.test(audit) && /Attachment upload/.test(audit) && /Job stage/.test(audit), "audit log has markup, upload and stage events");
await page.goto(guestJob);
await page.screenshot({ path: `${SHOTS}/05-owner-job.png`, fullPage: true });
const asm = await page.goto(BASE + "/assemblies");
await page.click("text=Segmental retaining wall");
await page.screenshot({ path: `${SHOTS}/06-assembly.png`, fullPage: true });
await page.goto(BASE + "/catalog");
await page.click("text=3/4\" crushed base (road base)");
await page.screenshot({ path: `${SHOTS}/07-catalog-item.png`, fullPage: true });
await browser.close();
console.log("ALL PASSED");
