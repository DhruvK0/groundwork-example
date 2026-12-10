// Job lifecycle state machine. Pure rules here; persistence in jobs.ts.
export const STAGES = [
  "LEAD", "SITE_VISIT", "DESIGN", "ESTIMATE", "PROPOSAL_SENT", "WON", "LOST",
  "CONTRACTED", "SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE", "FINAL_INVOICE",
  "CLOSED", "WARRANTY", "ARCHIVED",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  LEAD: "Lead", SITE_VISIT: "Site visit", DESIGN: "Design", ESTIMATE: "Estimate",
  PROPOSAL_SENT: "Proposal sent", WON: "Won", LOST: "Lost", CONTRACTED: "Contract & deposit",
  SCHEDULED: "Scheduled", IN_PROGRESS: "In progress", SUBSTANTIALLY_COMPLETE: "Substantially complete",
  FINAL_INVOICE: "Final invoice", CLOSED: "Closed", WARRANTY: "Warranty", ARCHIVED: "Archived",
};

export const STAGE_GROUP: Record<Stage, "Sell" | "Build" | "Close" | "Lost"> = {
  LEAD: "Sell", SITE_VISIT: "Sell", DESIGN: "Sell", ESTIMATE: "Sell", PROPOSAL_SENT: "Sell", WON: "Build",
  LOST: "Lost", CONTRACTED: "Build", SCHEDULED: "Build", IN_PROGRESS: "Build", SUBSTANTIALLY_COMPLETE: "Build",
  FINAL_INVOICE: "Close", CLOSED: "Close", WARRANTY: "Close", ARCHIVED: "Close",
};

const PRE_WON: Stage[] = ["LEAD", "SITE_VISIT", "DESIGN", "ESTIMATE", "PROPOSAL_SENT"];

export const TRANSITIONS: Record<Stage, Stage[]> = {
  LEAD: ["SITE_VISIT", "ESTIMATE", "LOST"],
  SITE_VISIT: ["DESIGN", "ESTIMATE", "LOST"],
  DESIGN: ["ESTIMATE", "LOST"],
  ESTIMATE: ["PROPOSAL_SENT", "DESIGN", "LOST"],
  PROPOSAL_SENT: ["WON", "LOST", "ESTIMATE"],
  WON: ["CONTRACTED"],
  LOST: ["ESTIMATE"], // deals revive
  CONTRACTED: ["SCHEDULED"],
  SCHEDULED: ["IN_PROGRESS"],
  IN_PROGRESS: ["SUBSTANTIALLY_COMPLETE"],
  SUBSTANTIALLY_COMPLETE: ["FINAL_INVOICE", "IN_PROGRESS"],
  FINAL_INVOICE: ["CLOSED"],
  CLOSED: ["WARRANTY", "ARCHIVED"],
  WARRANTY: ["ARCHIVED"],
  ARCHIVED: [],
};

/** Stages where change orders are allowed (spec §4). */
export const CHANGE_ORDER_STAGES: Stage[] = ["SCHEDULED", "IN_PROGRESS", "SUBSTANTIALLY_COMPLETE"];

export const LOST_REASONS = ["PRICE", "TIMING", "COMPETITOR", "NO_RESPONSE", "NOT_A_FIT", "OTHER"] as const;
export type LostReason = (typeof LOST_REASONS)[number];

export type TransitionRequest = { from: Stage; to: Stage; reason?: string | null; lostReason?: LostReason | null };

export function validateTransition(r: TransitionRequest): string | null {
  if (!TRANSITIONS[r.from].includes(r.to)) return `Can't move a job from ${STAGE_LABEL[r.from]} to ${STAGE_LABEL[r.to]}.`;
  if (r.to === "LOST" && !r.lostReason) return "Pick a reason the job was lost.";
  if (r.to === "LOST" && r.lostReason === "OTHER" && !r.reason?.trim()) return "Describe why the job was lost.";
  if (r.from === "LOST" && !r.reason?.trim()) return "Say why this job is being reopened.";
  // backward moves need a reason so the history makes sense
  if (isBackward(r.from, r.to) && r.from !== "LOST" && !r.reason?.trim()) return "Moving a job backwards needs a reason.";
  return null;
}

export function isBackward(from: Stage, to: Stage) {
  return STAGES.indexOf(to) < STAGES.indexOf(from) && to !== "LOST";
}

export const isPreWon = (s: Stage) => PRE_WON.includes(s);
export const isOpen = (s: Stage) => !["LOST", "ARCHIVED"].includes(s);
