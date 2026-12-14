import type { SessionGoalPayload, SessionGoalStatus } from "@/lib/sessionGoalMetadata";
import type { Session } from "@/lib/opencode/model";

export const GOAL_DIRECTORY = "/work/app";

export const goalPayload = (status: SessionGoalStatus, objective: string): SessionGoalPayload => ({
  id: `goal-${status}`,
  objective,
  objectiveFile: false,
  status,
  tokenBudget: null,
  tokensUsed: 0,
  turnsUsed: 0,
  statusReason: "",
  evaluationProviderID: "",
  evaluationModelID: "",
  lastAccountedMessageID: "",
  createdAt: 0,
  updatedAt: 0,
});

export const goalSession = (id: string, goal: SessionGoalPayload | null): Session => ({
  id,
  title: id,
  projectID: "proj-1",
  directory: GOAL_DIRECTORY,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
  metadata: goal ? { openchamber: { goal: { ...goal } } } : undefined,
});

export type WorkStatusGoalRowState = { id: string; width: number; direction: "ltr" | "rtl"; goal: SessionGoalPayload | null };

export const workStatusGoalRowStates: readonly WorkStatusGoalRowState[] = [
  { id: "work-status-goal-row-active", width: 420, direction: "ltr", goal: goalPayload("active", "Ship the invoices export with tests") },
  { id: "work-status-goal-row-paused", width: 420, direction: "ltr", goal: goalPayload("paused", "Migrate the settings page to the new form") },
  { id: "work-status-goal-row-blocked", width: 420, direction: "ltr", goal: goalPayload("blocked", "Wait for the API keys") },
  { id: "work-status-goal-row-complete", width: 420, direction: "ltr", goal: goalPayload("complete", "Fix the flaky upload test") },
  { id: "work-status-goal-row-none", width: 420, direction: "ltr", goal: null },
  { id: "work-status-goal-row-long", width: 220, direction: "ltr", goal: goalPayload("budgetLimited", "Rewrite the whole sync engine so every store reconciles from authoritative state after a reconnect") },
  { id: "work-status-goal-row-rtl", width: 420, direction: "rtl", goal: goalPayload("active", "إطلاق تصدير الفواتير") },
];
