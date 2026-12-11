import { PrismaClient } from "@prisma/client";
import { jobFinancials, costingByType } from "../src/lib/billing";
const db = new PrismaClient();
const $ = (c: number) => (c / 100).toFixed(0).padStart(8);
(async () => {
  const jobs = await db.job.findMany({ orderBy: { number: "asc" } });
  for (const j of jobs) {
    const f = await jobFinancials(db, j.id);
    if (!f.contract.baseline) continue;
    const w = f.wip;
    console.log(`#${j.number} ${j.stage.padEnd(22)} contract${$(w.contractCents)} estCost${$(w.estCostCents)} cost${$(w.costToDateCents)} ${(w.pctCompleteBps / 100).toFixed(0).padStart(3)}% earned${$(w.earnedCents)} billed${$(w.billedCents)} coll${$(w.collectedCents)} o/u${$(w.overUnderCents)} margin ${((w.projectedMarginBps ?? 0) / 100).toFixed(1)}%`);
  }
  const ip = jobs.find((j) => j.stage === "IN_PROGRESS")!;
  console.log(await costingByType(db, ip.id));
  console.log(await db.commissionAccrual.findMany({ include: { user: true } }).then((a) => a.map((x) => `${x.user.name} ${x.source} ${x.amountCents / 100}`)));
  await db.$disconnect();
})();
