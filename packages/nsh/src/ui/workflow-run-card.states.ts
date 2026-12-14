import type { WorkflowRun } from "@/lib/workflows/model";

import type { WorkflowRunsStatus } from "./workflow-run-card";

export type WorkflowRunCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId: string;
  runId: string;
  status: WorkflowRunsStatus;
  run: WorkflowRun | null;
};

const agent = (key: string, phase: string | null, state: "queued" | "running" | "completed" | "failed" | "stopped") => ({ key, label: key, phase, state });

const run = (id: string, patch: Partial<WorkflowRun>): WorkflowRun => ({
  id,
  parentSessionId: `ses-${id}`,
  directory: "/home/dev/openchamber",
  name: "audit-routes",
  description: "Audit every server route for missing auth checks and write one finding per route.",
  state: "running",
  attempt: 1,
  createdAt: 0,
  currentPhase: "Audit",
  phases: ["Find", "Audit"],
  agents: [agent("find-1", "Find", "completed"), agent("audit-1", "Audit", "completed"), agent("audit-2", "Audit", "running"), agent("audit-3", "Audit", "queued")],
  steps: [],
  questions: [],
  logs: [],
  ...patch,
});

const state = (key: string, status: WorkflowRunsStatus, patch: Partial<WorkflowRun> | null, width = 420, direction: "ltr" | "rtl" = "ltr"): WorkflowRunCardState => ({
  id: `workflow-run-card-${key}`,
  width,
  direction,
  sessionId: `ses-run-${key}`,
  runId: `run-${key}`,
  status,
  run: patch ? run(`run-${key}`, patch) : null,
});

export const workflowRunCardStates: readonly WorkflowRunCardState[] = [
  state("running", "ready", {}),
  state("awaiting-approval", "ready", { state: "awaiting-approval", agents: [], currentPhase: null }),
  state("waiting", "ready", { state: "waiting" }),
  state("completed", "ready", { state: "completed", agents: [agent("find-1", "Find", "completed"), agent("audit-1", "Audit", "completed")] }),
  state("failed", "ready", { state: "failed", error: "Agent audit-2 failed: the model returned no answer after 3 attempts." }),
  state("stopped-old", "ready", { state: "stopped", version: 1, error: "Stopped by the user." }),
  state("declined", "ready", { state: "declined", agents: [] }),
  state("unphased", "ready", { phases: [], agents: [agent("solo", null, "running")] }),
  state("loading", "loading", null),
  state("load-failed", "error", null),
  state("missing", "ready", null),
  state("long", "ready", { name: "migrate-every-settings-section-to-the-new-layout-and-check-it-twice", description: "Move every Settings section onto the shared layout, keep the search anchors, and compare each page against the old one before and after the move, in both themes and on a phone." }),
  state("narrow", "ready", { state: "awaiting-approval" }, 220),
  state("rtl", "ready", { name: "تدقيق المسارات", description: "تدقيق كل مسار في الخادم بحثًا عن فحوصات مفقودة." }, 420, "rtl"),
];
