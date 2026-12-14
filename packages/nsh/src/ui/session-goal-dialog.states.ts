import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";

export type SessionGoalDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    open: boolean;
    goal?: SessionGoalPayload;
    goalCheckAvailable?: boolean;
    isMobile?: boolean;
    objectiveContent?: string | null;
  };
  action?: "pending" | "error";
};

const active: SessionGoalPayload = {
  id: "goal-1",
  objective: "Ship it",
  objectiveFile: false,
  status: "active",
  tokenBudget: null,
  tokensUsed: 300,
  turnsUsed: 3,
  statusReason: "",
  evaluationProviderID: "",
  evaluationModelID: "",
  lastAccountedMessageID: "",
  createdAt: 1,
  updatedAt: 1,
};

const longObjective = [
  "راجع جميع نتائج الاختبارات في كل بيئة مدعومة، ثم تحقّق من أن الإصلاح يعمل بعد إعادة التشغيل.",
  "أعد تشغيل الاختبارات التي فشلت سابقًا، وسجّل ما تغيّر والخطوات التي اتبعتها للتحقّق منه.",
].join("\n\n");

const desktop = { width: 1280, direction: "ltr", locale: "en" } as const;
const rtl = { direction: "rtl", locale: "ar" } as const;
export const goalFixtureDirectory = "/session-goal-fixture";
export const goalNearLimit = `Start ${"x".repeat(4988)} End`;

export const sessionGoalDialogStates: readonly SessionGoalDialogState[] = [
  { ...desktop, id: "session-goal-dialog", props: { open: true } },
  { ...desktop, id: "session-goal-dialog-closed", props: { open: false, goal: active } },
  { ...desktop, id: "session-goal-dialog-unavailable", props: { open: true, goalCheckAvailable: false } },
  { ...desktop, id: "session-goal-dialog-active", props: { open: true, goal: active } },
  { ...desktop, id: "session-goal-dialog-near-limit", props: { open: true, goal: { ...active, objective: goalNearLimit } } },
  {
    ...desktop,
    id: "session-goal-dialog-paused",
    props: { open: true, goal: { ...active, status: "paused", tokenBudget: 1_000, statusReason: "paused by user" } },
  },
  {
    ...desktop,
    id: "session-goal-dialog-blocked",
    props: { open: true, goal: {
      ...active, status: "blocked", statusReason: "The evaluation model could not confirm the result.",
      evaluationProviderID: "example-provider",
      evaluationModelID: "independent-evaluation-model",
    } },
  },
  {
    ...desktop,
    id: "session-goal-dialog-budget-limited",
    props: { open: true, goal: {
      ...active, status: "budgetLimited", tokensUsed: 1_000_000, tokenBudget: 1_000_000,
      statusReason: "The goal used its entire token budget.",
    } },
  },
  {
    ...desktop,
    id: "session-goal-dialog-complete",
    props: { open: true, goal: { ...active, status: "complete", objective: "Verify the release.\nPublish the results." } },
  },
  {
    ...desktop,
    id: "session-goal-dialog-file-loading",
    props: { open: true, goal: { ...active, objective: "", objectiveFile: true }, objectiveContent: null },
  },
  {
    ...desktop,
    id: "session-goal-dialog-file-ready",
    props: { open: true, goal: { ...active, objective: "", objectiveFile: true }, objectiveContent: "Check the release notes." },
  },
  {
    ...desktop,
    ...rtl,
    id: "session-goal-dialog-rtl",
    props: { open: true, goal: { ...active, objective: longObjective, tokenBudget: 500_000 } },
  },
  {
    ...desktop,
    ...rtl,
    id: "session-goal-dialog-narrow",
    width: 390,
    props: { open: true, goal: {
      ...active, status: "complete", objectiveFile: true, objective: "",
    }, objectiveContent: Array<string>(6).fill(longObjective).join("\n\n") },
  },
  {
    ...desktop,
    id: "session-goal-dialog-mobile",
    width: 390,
    props: { open: true, isMobile: true },
  },
  { ...desktop, id: "session-goal-dialog-pending", props: { open: true, goal: active }, action: "pending" },
  { ...desktop, id: "session-goal-dialog-error", props: { open: true, goal: active }, action: "error" },
];

export function sessionGoalDialogState(id: string) {
  return sessionGoalDialogStates.find((state) => state.id === id) ?? sessionGoalDialogStates[0];
}
