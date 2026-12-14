import type { SavedWorkflow } from "@/lib/workflows/api";
import type { WorkflowRun } from "@/lib/workflows/model";
import type { RunOwner } from "@/lib/workflows/runOwners";

const DAY = Date.UTC(2026, 10, 3, 9, 30);

const run = (id: string, name: string, state: WorkflowRun["state"], extra: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id,
  parentSessionId: "ses_owner",
  directory: "/work/openchamber",
  name,
  description: "",
  state,
  attempt: 1,
  createdAt: DAY,
  currentPhase: null,
  phases: [],
  agents: [],
  steps: [],
  questions: [],
  logs: [],
  ...extra,
});

export const workflowsNavigatorRuns: WorkflowRun[] = [
  run("run-ask", "audit-routes", "running", {
    questions: [{ key: "scope", question: "Audit the admin routes too?", choices: ["Yes", "No"], phase: null, askedAt: DAY }],
  }),
  run("run-live", "migrate-icons", "running", { startedAt: DAY }),
  run("run-approval", "check-translations", "awaiting-approval"),
  run("run-done-1", "audit-routes", "completed", { startedAt: DAY - 600_000, endedAt: DAY - 480_000, createdAt: DAY - 600_000 }),
  run("run-done-2", "audit-routes", "failed", { startedAt: DAY - 900_000, endedAt: DAY - 899_000, createdAt: DAY - 900_000, error: "Agent stopped answering" }),
  run("run-cron", "nightly-review", "completed", { trigger: { key: "cron", index: 0, kind: "cron" }, startedAt: DAY - 86_400_000, endedAt: DAY - 86_000_000, createdAt: DAY - 86_400_000 }),
  run("run-retired", "retired-workflow", "completed", { createdAt: DAY - 172_800_000 }),
  ...Array.from({ length: 6 }, (_, index) => run(`run-old-${index}`, "audit-routes", "completed", { createdAt: DAY - (index + 2) * 3_600_000 })),
];

export const workflowsNavigatorSaved: SavedWorkflow[] = [
  { name: "audit-routes", description: "Audits every route for missing auth checks" },
  { name: "nightly-review", description: "Reviews yesterday's merges", triggers: [{ cron: "0 3 * * *" }] },
  { name: "broken-script", error: "SyntaxError: Unexpected token in line 12" },
  { name: "ревʼю-перекладів-з-дуже-довгою-назвою", description: "Перевіряє переклади кожної мови і пише звіт із помилками" },
];

export const workflowsNavigatorTitles = (sessionId: string): RunOwner =>
  sessionId === "ses_owner" ? { deleted: false, title: "Port the icons" } : { deleted: true };

export type WorkflowsNavigatorState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: { selection: { kind: "run"; runId: string } | { kind: "saved"; name: string } | null; actionsAtRest: boolean; touch: boolean; empty?: boolean; ownsHeader?: boolean };
};

export const workflowsNavigatorStates: readonly WorkflowsNavigatorState[] = [
  { id: "workflows-navigator-base", width: 300, height: 900, direction: "ltr", props: { selection: { kind: "run", runId: "run-done-2" }, actionsAtRest: false, touch: false } },
  { id: "workflows-navigator-saved-selected", width: 300, height: 900, direction: "ltr", props: { selection: { kind: "saved", name: "nightly-review" }, actionsAtRest: true, touch: false } },
  { id: "workflows-navigator-touch", width: 300, height: 1100, direction: "ltr", props: { selection: null, actionsAtRest: true, touch: true } },
  { id: "workflows-navigator-empty", width: 300, height: 120, direction: "ltr", props: { selection: null, actionsAtRest: false, touch: false, empty: true } },
  { id: "workflows-navigator-narrow", width: 200, height: 900, direction: "ltr", props: { selection: null, actionsAtRest: false, touch: false } },
  { id: "workflows-navigator-rtl", width: 300, height: 900, direction: "rtl", props: { selection: null, actionsAtRest: false, touch: false } },
  { id: "workflows-navigator-header", width: 300, height: 900, direction: "ltr", props: { selection: { kind: "run", runId: "run-retired" }, actionsAtRest: false, touch: false, ownsHeader: true } },
];
