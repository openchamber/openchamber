import type { WorkflowRun } from "@/lib/workflows/model";

export type RunViewState = {
  id: string;
  run: WorkflowRun;
  wide: boolean;
  width?: number;
  fit?: "compact" | "tight" | "narrow";
  direction?: "rtl";
  result?: string | { saved: number };
  noDetail?: boolean;
  detailFails?: boolean;
  ownerDeleted?: boolean;
  otherOwner?: boolean;
  holdAction?: boolean;
  deleteFails?: boolean;
};

const created = Date.UTC(2024, 5, 1, 12, 30);
const base = {
  id: "run-fixture", version: 2, directory: "/repo", parentSessionId: null, name: "Prepare release notes", description: "Collect and summarize changes", state: "running",
  attempt: 1, createdAt: created, startedAt: created + 1000, currentPhase: "Write", phases: ["Write"], steps: [], questions: [],
  agents: [{ key: "writer", label: "Writer", phase: "Write", state: "running" }], logs: [{ at: created + 1000, message: "Preparing release notes" }],
} satisfies WorkflowRun;

const ready = { ...base, state: "completed", endedAt: created + 4000, agents: [{ ...base.agents[0], state: "completed" }] } satisfies WorkflowRun;
const failure = { ...base, state: "failed", endedAt: created + 4000, error: "Could not read release notes", agents: [{ ...base.agents[0], state: "failed", error: "Missing release notes" }] } satisfies WorkflowRun;
const withOwner = { ...ready, parentSessionId: "owner" };

export const workflowRunViewStates: readonly RunViewState[] = [
  { id: "running", run: base, wide: true },
  { id: "approval", run: { ...base, state: "awaiting-approval" }, wide: true },
  { id: "approval-pending", run: { ...base, state: "awaiting-approval" }, wide: true, holdAction: true },
  { id: "waiting", run: { ...base, state: "waiting" }, wide: true },
  { id: "question", run: { ...base, questions: [{ key: "ask", question: "Publish the notes?", askedAt: created + 2000, choices: ["Publish", "Keep draft"], phase: "Write" }] }, wide: true },
  { id: "completed-text", run: ready, result: "Release notes saved to the draft.", wide: true },
  { id: "completed-json", run: ready, result: { saved: 3 }, wide: true },
  { id: "completed-empty", run: ready, wide: true },
  { id: "completed-loading", run: ready, wide: true, noDetail: true },
  { id: "completed-load-failed", run: ready, wide: true, detailFails: true },
  { id: "failed", run: failure, wide: true },
  { id: "failed-v1", run: { ...failure, version: 1 }, wide: true },
  { id: "stopped", run: { ...ready, state: "stopped", error: "Stopped while preparing notes" }, wide: true },
  { id: "declined", run: { ...ready, state: "declined" }, wide: true },
  { id: "owner-wide", run: withOwner, wide: true, otherOwner: true },
  { id: "owner-narrow", run: withOwner, wide: false, otherOwner: true, fit: "tight", width: 320 },
  { id: "owner-current", run: withOwner, wide: true },
  { id: "owner-deleted", run: withOwner, wide: true, ownerDeleted: true, otherOwner: true },
  { id: "delete-failed", run: ready, wide: true, deleteFails: true },
  { id: "compact", run: ready, wide: true, fit: "compact", width: 410 },
  { id: "measured-phone", run: ready, wide: false, width: 260 },
  { id: "measured-wide", run: ready, wide: true, width: 460 },
  { id: "narrow", run: { ...base, name: "A long workflow name that exceeds the space beside the run action" }, wide: false, fit: "narrow", width: 240 },
  { id: "rtl", run: { ...ready, name: "تحضير ملاحظات الإصدار" }, wide: false, width: 390, direction: "rtl" },
];

export function workflowRunViewState(id: string): RunViewState {
  return workflowRunViewStates.find((state) => state.id === id) ?? workflowRunViewStates[0];
}

export const runDetailResponse = (state: RunViewState) => ({ runId: state.run.id, logs: state.run.logs, script: 'return "Release notes saved to the draft.";', result: state.result });
