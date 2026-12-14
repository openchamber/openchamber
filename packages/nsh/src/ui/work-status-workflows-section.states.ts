import {
  groupWorkflowAgentsByPhase,
  isWorkflowRunOpen,
  type WorkflowAgent,
  type WorkflowAgentState,
  type WorkflowRun,
  type WorkflowRunState,
} from "@/lib/workflows/model";

import type { I18nKey } from "../lib/i18n";
import type { icons } from "./icons";

export type FixtureLook = { icon: keyof typeof icons; colorToken?: "status-warning" | "status-info" | "status-success" | "status-error"; labelKey: I18nKey };
export type FixtureWait = "permission" | "question";

export const fixtureRunLooks = {
  "awaiting-approval": { icon: "time", colorToken: "status-warning", labelKey: "chat.workflow.state.awaitingApproval" },
  running: { icon: "record-circle", colorToken: "status-info", labelKey: "chat.workflow.state.running" },
  waiting: { icon: "question", colorToken: "status-warning", labelKey: "chat.workflow.state.waiting" },
  completed: { icon: "checkbox-circle", colorToken: "status-success", labelKey: "chat.workflow.state.completed" },
  failed: { icon: "close-circle", colorToken: "status-error", labelKey: "chat.workflow.state.failed" },
  stopped: { icon: "stop", labelKey: "chat.workflow.state.stopped" },
  declined: { icon: "close-circle", labelKey: "chat.workflow.state.declined" },
} satisfies Record<WorkflowRunState, FixtureLook>;

export const fixtureAgentLooks = {
  queued: { icon: "time", labelKey: "chat.workflow.agent.queued" },
  running: { icon: "record-circle", colorToken: "status-info", labelKey: "chat.workflow.agent.running" },
  completed: { icon: "checkbox-circle", colorToken: "status-success", labelKey: "chat.workflow.agent.completed" },
  failed: { icon: "close-circle", colorToken: "status-error", labelKey: "chat.workflow.agent.failed" },
  stopped: { icon: "stop", labelKey: "chat.workflow.agent.stopped" },
} satisfies Record<WorkflowAgentState, FixtureLook>;

export const fixtureWaitLooks = {
  permission: { icon: "alert", colorToken: "status-warning", labelKey: "chat.workStatus.subagent.needsPermission" },
  question: { icon: "alert", colorToken: "status-warning", labelKey: "chat.workStatus.subagent.askedQuestion" },
} satisfies Record<FixtureWait, FixtureLook>;

export type WorkStatusWorkflowsSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId: string;
  directory: string | null;
  runs: readonly WorkflowRun[];
  waits?: Readonly<Record<string, FixtureWait>>;
};

const agent = (key: string, label: string, phase: string | null, state: WorkflowAgentState, extra: Partial<WorkflowAgent> = {}): WorkflowAgent => ({
  key,
  label,
  phase,
  state,
  sessionId: `ses_${key}`,
  ...extra,
});

const run = (id: string, name: string, state: WorkflowRunState, extra: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id,
  version: 2,
  parentSessionId: null,
  directory: "/work/openchamber",
  name,
  description: `${name}: reviews every changed file`,
  state,
  attempt: 1,
  createdAt: 1_765_000_000_000,
  currentPhase: null,
  phases: [],
  agents: [],
  steps: [],
  questions: [],
  logs: [],
  ...extra,
});

const reviewAgents = [
  agent("find-1", "Find changed routes", "Find", "completed"),
  agent("find-2", "Find changed stores", "Find", "completed", { replayed: true }),
  agent("audit-1", "Audit routes/session.ts", "Audit", "running"),
  agent("audit-2", "Audit routes/files.ts", "Audit", "failed", { error: "The agent stopped answering" }),
  agent("audit-3", "Audit routes/git.ts", "Audit", "queued"),
  agent("extra-1", "Summarize the findings", null, "completed"),
];

const reviewRun = run("run-review", "audit-routes", "running", {
  currentPhase: "Audit",
  phases: ["Find", "Audit"],
  agents: reviewAgents,
});

const mixedRuns: readonly WorkflowRun[] = [
  run("run-declined", "nightly-cleanup", "declined"),
  run("run-failed", "migrate-files", "failed", { error: "Two agents failed" }),
  run("run-old", "release-notes", "failed", { version: 1 }),
  run("run-done", "triage-issues", "completed"),
  run("run-waiting", "ask-before-merge", "waiting"),
  reviewRun,
  run("run-approval", "deploy-preview", "awaiting-approval"),
];

const waitingAgents = [
  agent("ask-1", "Ask about the schema", "Plan", "running"),
  agent("ask-2", "Request write access", "Plan", "running"),
  agent("ask-3", "Check the lockfile", "Plan", "stopped"),
];

const longRun = run("run-long", "a-workflow-with-a-very-long-name-that-does-not-fit-the-status-panel", "running", {
  currentPhase: "A phase whose title runs long enough to truncate",
  phases: ["A phase whose title runs long enough to truncate"],
  agents: [agent("long-1", "An agent label long enough to be cut off at the end of the row", "A phase whose title runs long enough to truncate", "running")],
});

const rtlRun = run("run-rtl", "مراجعة المسارات", "running", {
  currentPhase: "تدقيق",
  phases: ["بحث", "تدقيق"],
  agents: [
    agent("rtl-1", "ابحث عن المسارات", "بحث", "completed"),
    agent("rtl-2", "دقق في ملف الجلسة", "تدقيق", "running"),
  ],
});

export const workStatusWorkflowsSectionStates: readonly WorkStatusWorkflowsSectionState[] = [
  { id: "work-status-workflows-section-panel", width: 300, direction: "ltr", sessionId: "ses_panel", directory: "/work/openchamber", runs: mixedRuns },
  { id: "work-status-workflows-section-tree", width: 300, direction: "ltr", sessionId: "ses_tree", directory: null, runs: mixedRuns },
  {
    id: "work-status-workflows-section-waits", width: 300, direction: "ltr", sessionId: "ses_waits", directory: null,
    runs: [run("run-asks", "plan-schema", "waiting", { currentPhase: "Plan", phases: ["Plan"], agents: waitingAgents })],
    waits: { "ses_ask-1": "question", "ses_ask-2": "permission" },
  },
  { id: "work-status-workflows-section-long", width: 300, direction: "ltr", sessionId: "ses_long", directory: "/work/openchamber", runs: [longRun] },
  { id: "work-status-workflows-section-long-tree", width: 300, direction: "ltr", sessionId: "ses_long_tree", directory: null, runs: [longRun] },
  { id: "work-status-workflows-section-narrow", width: 180, direction: "ltr", sessionId: "ses_narrow", directory: null, runs: [reviewRun] },
  { id: "work-status-workflows-section-rtl", width: 300, direction: "rtl", sessionId: "ses_rtl", directory: null, runs: [rtlRun] },
];

export function workflowRowIds(state: WorkStatusWorkflowsSectionState): string[] {
  const ids: string[] = [];
  for (const item of state.runs.slice().reverse()) {
    ids.push(`${state.id}-run-${item.id}`);
    if (state.directory !== null || !isWorkflowRunOpen(item)) continue;
    groupWorkflowAgentsByPhase(item).forEach((phase, index) => {
      ids.push(`${state.id}-run-${item.id}-phase-${index}`);
      for (const member of phase.agents) ids.push(`${state.id}-agent-${member.key}`);
    });
  }
  return ids;
}

export function workflowRunActionIds(state: WorkStatusWorkflowsSectionState, item: WorkflowRun): string[] {
  const base = `${state.id}-run-${item.id}`;
  if (item.state === "awaiting-approval") return [`${base}-approve`, `${base}-decline`];
  if (state.directory === null && (item.state === "running" || item.state === "waiting")) return [`${base}-stop`];
  if ((item.state === "failed" || item.state === "stopped") && item.version !== 1) return [`${base}-resume`];
  return [];
}
