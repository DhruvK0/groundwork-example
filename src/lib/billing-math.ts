// Pure money math for billing, fees, WIP and commissions.
export function feeCents(amountCents: number, method: "CARD" | "ACH" | string, org: { cardFeeBps: number; cardFeeFixedCents: number; achFeeBps: number; achFeeCapCents: number }) {
  if (method === "CARD") return Math.round((amountCents * org.cardFeeBps) / 10000) + org.cardFeeFixedCents;
  if (method === "ACH") return Math.min(org.achFeeCapCents, Math.round((amountCents * org.achFeeBps) / 10000));
  return 0;
}

export type WipInput = { contractCents: number; estCostCents: number; costToDateCents: number; billedCents: number; collectedCents: number };
export function wipRow(j: WipInput) {
  const pct = j.estCostCents > 0 ? Math.min(1, j.costToDateCents / j.estCostCents) : 0;
  const earned = Math.round(pct * j.contractCents);
  const overUnder = j.billedCents - earned; // + overbilled (liability), - underbilled (asset)
  return {
    ...j,
    pctCompleteBps: Math.round(pct * 10000),
    earnedCents: earned,
    overUnderCents: overUnder,
    projectedGpCents: j.contractCents - j.estCostCents,
    projectedMarginBps: j.contractCents ? Math.round(((j.contractCents - j.estCostCents) / j.contractCents) * 10000) : null,
    costToComplete: Math.max(0, j.estCostCents - j.costToDateCents),
    arCents: j.billedCents - j.collectedCents,
  };
}

export type Rule = { basis: "PRICE" | "GROSS_PROFIT"; rateBps: number; minMarginBps: number | null };
/** Commission on a slice of revenue (and its cost). Returns 0 when the job is under the rule's minimum margin. */
export function commissionCents(rule: Rule, priceCents: number, costCents: number, jobMarginBps: number | null) {
  if (rule.minMarginBps != null && (jobMarginBps == null || jobMarginBps < rule.minMarginBps)) return 0;
  const basis = rule.basis === "PRICE" ? priceCents : priceCents - costCents;
  return Math.round((basis * rule.rateBps) / 10000);
}

export function agingBucket(dueAt: Date | null, now = new Date()) {
  if (!dueAt) return "Current";
  const days = Math.floor((+now - +dueAt) / 86400000);
  if (days <= 0) return "Current";
  if (days <= 30) return "1–30";
  if (days <= 60) return "31–60";
  if (days <= 90) return "61–90";
  return "90+";
}
export const AGING_BUCKETS = ["Current", "1–30", "31–60", "61–90", "90+"];

/** Split a contract value across billing schedule percentages so the parts add up exactly. */
export function allocate(totalCents: number, bpsList: number[]): number[] {
  const out = bpsList.map((b) => Math.floor((totalCents * b) / 10000));
  const diff = totalCents - out.reduce((a, b) => a + b, 0);
  if (out.length) out[out.length - 1] += diff;
  return out;
}
