import type { SavedWorkflow } from "@/lib/workflows/api";
import { workflowRunSchema } from "@/lib/workflows/model";
import type { WorkflowRun } from "@/lib/workflows/model";

export type SavedWorkflowPageState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  wide: boolean;
  workflow: SavedWorkflow;
  runs: WorkflowRun[];
};

export const SAVED_WORKFLOW_DIRECTORY = "/workspace/openchamber";
export const SAVED_WORKFLOW_OWNER_TITLE = "Fix the flaky tests";

const START = Date.UTC(2026, 2, 4, 10, 15);

const run = (index: number, state: WorkflowRun["state"], options: { trigger?: "cron" | "event" | "webhook"; error?: string; parent?: boolean } = {}): WorkflowRun => workflowRunSchema.parse({
  id: `run-${index}`,
  trigger: options.trigger ? { key: "nightly", index: 0, kind: options.trigger } : undefined,
  parentSessionId: options.parent ? "ses_owner" : null,
  directory: SAVED_WORKFLOW_DIRECTORY,
  name: "triage-issues",
  description: "",
  state,
  attempt: 1,
  createdAt: START + index * 3_600_000,
  startedAt: START + index * 3_600_000,
  endedAt: state === "running" ? undefined : START + index * 3_600_000 + 12_340 + index * 1000,
  currentPhase: null,
  phases: [],
  agents: [],
  logs: [],
  error: options.error,
});

const WORKFLOW: SavedWorkflow = {
  name: "triage-issues",
  description: "Every morning, labels the issues opened since yesterday and drafts replies for the ones that need the maintainer.",
  phases: ["Find", "Label", "Draft"],
  args: { labels: { type: "array", items: "string" } },
};

const RUNS: WorkflowRun[] = [
  run(0, "completed", { trigger: "cron" }),
  run(1, "failed", { trigger: "cron", error: "GitHub rate limit" }),
  run(2, "completed", { parent: true }),
  run(3, "running"),
  run(4, "failed", { parent: true, error: "The agent stopped answering" }),
  run(5, "completed", { trigger: "webhook" }),
  run(6, "completed", { trigger: "event" }),
];

export const savedWorkflowPageStates: readonly SavedWorkflowPageState[] = [
  { id: "saved-workflow-page-narrow", width: 360, height: 760, direction: "ltr", wide: false, workflow: WORKFLOW, runs: RUNS },
  { id: "saved-workflow-page-wide", width: 760, height: 560, direction: "ltr", wide: true, workflow: WORKFLOW, runs: RUNS.slice(0, 3) },
  { id: "saved-workflow-page-error", width: 360, height: 520, direction: "ltr", wide: false, workflow: { name: "broken", error: "SyntaxError: Unexpected token in .openchamber/workflows/broken.js:12" }, runs: [] },
  { id: "saved-workflow-page-rtl", width: 360, height: 760, direction: "rtl", wide: false, workflow: WORKFLOW, runs: RUNS.slice(0, 2) },
];
