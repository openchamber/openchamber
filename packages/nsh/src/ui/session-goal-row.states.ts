import type { SessionGoalRowProps } from "./session-goal-row";

type StateProps = Pick<SessionGoalRowProps, "sessionId" | "directory" | "goal" | "enabled" | "objectiveContent" | "sessionStatus" | "waitingForSubagents" | "busy">;

export type SessionGoalRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: StateProps;
  actionResult?: "pending" | "failure";
};

const directory = "/session-goal-fixture";
const goal = {
  id: "goal-1",
  objective: "Ship it",
  objectiveFile: false,
  status: "active",
  tokenBudget: null,
  tokensUsed: 0,
  turnsUsed: 1,
  statusReason: "",
  evaluationProviderID: "",
  evaluationModelID: "",
  lastAccountedMessageID: "",
  createdAt: 0,
  updatedAt: 1,
} satisfies NonNullable<StateProps["goal"]>;
const budget = { tokensUsed: 12_500, tokenBudget: 1_000_000 };
const longObjective = "Préparer la documentation de mise à jour et vérifier que les exemples de configuration fonctionnent dans chaque espace de travail.";

function frame(name: string, width: number, props: Partial<StateProps> = {}, direction: "ltr" | "rtl" = "ltr"): SessionGoalRowState {
  const id = `session-goal-row-${name}`;
  return { id, width, direction, props: { sessionId: `ses_${name}`, directory, goal, ...props } };
}

export const sessionGoalRowStates: readonly SessionGoalRowState[] = [
  frame("evaluating", 520),
  frame("subagents", 520, { waitingForSubagents: true }),
  { ...frame("active", 520, { goal: { ...goal, ...budget }, sessionStatus: { type: "busy" } }), actionResult: "pending" },
  frame("paused", 520, { goal: { ...goal, ...budget, status: "paused" } }),
  frame("narrow", 310, { goal: { ...goal, ...budget, status: "paused", objective: longObjective } }),
  frame("rtl", 380, { goal: { ...goal, objective: longObjective }, sessionStatus: { type: "busy" } }, "rtl"),
  frame("blocked", 520, { goal: { ...goal, status: "blocked", tokensUsed: 450 } }),
  frame("budget-limited", 520, { goal: { ...goal, ...budget, status: "budgetLimited" } }),
  frame("complete", 520, { goal: { ...goal, status: "complete", tokensUsed: 1_200 } }),
  frame("objective-loading", 520, { goal: { ...goal, objective: "", objectiveFile: true } }),
  frame("objective-loaded", 520, { goal: { ...goal, objective: "", objectiveFile: true }, objectiveContent: longObjective }),
  { ...frame("busy", 520, { busy: true, goal: { ...goal, status: "paused" } }), actionResult: "pending" },
  { ...frame("failure", 520, { goal: { ...goal, status: "blocked" } }), actionResult: "failure" },
  frame("no-session", 520, { sessionId: null }),
  frame("no-goal", 520, { goal: null }),
];
