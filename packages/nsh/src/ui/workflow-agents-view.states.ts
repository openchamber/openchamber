import type { WorkflowAgent, WorkflowRun } from "@/lib/workflows/model";

const T = Date.UTC(2026, 10, 3, 9, 0);

const agent = (key: string, label: string, phase: string | null, state: WorkflowAgent["state"], extra: Partial<WorkflowAgent> = {}): WorkflowAgent => ({
  key, label, phase, state, ...extra,
});

const usage = (cost: number, tokens: number) => ({ cost, input: tokens, output: Math.round(tokens / 4), reasoning: 0, cacheRead: 0, cacheWrite: 0 });

export const workflowAgentsViewRun: WorkflowRun = {
  id: "run-audit",
  parentSessionId: "ses_owner",
  directory: "/work/openchamber",
  name: "audit-routes",
  description: "",
  state: "completed",
  attempt: 1,
  createdAt: T,
  startedAt: T,
  endedAt: T + 754_000,
  currentPhase: null,
  phases: ["Find", "Audit"],
  agents: [
    agent("find-1", "List the routes", "Find", "completed", { startedAt: T, endedAt: T + 42_000, model: "anthropic/claude-opus-5-5", usage: usage(0.42, 18_400), sessionId: "ses_find" }),
    agent("audit-1", "Audit /api/sessions", "Audit", "completed", { startedAt: T + 60_000, endedAt: T + 400_000, model: "openai/gpt-5.5", usage: usage(1.07, 52_000) }),
    agent("audit-2", "Audit /api/провайдери з дуже довгою назвою маршруту", "Audit", "failed", { startedAt: T + 61_000, endedAt: T + 300_000, model: "anthropic/claude-opus-5-5", error: "The agent stopped answering", usage: usage(0.2, 9_000) }),
    agent("audit-3", "Audit /api/health", "Audit", "completed", { replayed: true }),
  ],
  steps: [{ key: "collect", name: "Collect the findings", phase: "Audit", state: "completed", startedAt: T + 700_000, endedAt: T + 701_000, preview: "3 findings" }],
  questions: [{ key: "scope", question: "Audit the admin routes too?", choices: ["Yes", "No"], phase: "Audit", askedAt: T + 50_000, answer: { choice: "Yes", note: "" } }],
  logs: [{ at: T + 10_000, message: "Found 42 routes" }],
};

export const WORKFLOW_AGENTS_VIEW_ID = "workflow-agents-view";
export const WORKFLOW_AGENTS_VIEW_FRAME = { width: 520, height: 640 };
