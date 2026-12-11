// Seeds the demo firm only when the database has no organization yet, so redeploys keep your data.
// To reset a deployed demo on purpose, run `npm run seed` against its database.
import { PrismaClient } from "@prisma/client";
import { execSync } from "node:child_process";

const db = new PrismaClient();
(async () => {
  const orgs = await db.organization.count();
  await db.$disconnect();
  if (orgs > 0) { console.log(`Database already has ${orgs} organization(s); skipping seed.`); return; }
  console.log("Empty database: seeding demo data…");
  execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env: process.env });
})().catch((e) => { console.error(e); process.exit(1); });
