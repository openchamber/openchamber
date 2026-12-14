import type { SavedWorkflow } from "@/lib/workflows/api";
import { workflowRunDetailSchema } from "@/lib/workflows/model";
import type { WorkflowRun, WorkflowRunDetail } from "@/lib/workflows/model";
import type { WorkflowPanelScreen } from "@/lib/workflows/panel";

export type WorkflowsPanelState = {
  id: string;
  directory: string | null;
  runs: WorkflowRun[];
  saved: SavedWorkflow[];
  screen: WorkflowPanelScreen;
  selectedId?: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  shown: boolean;
  mobile?: boolean;
  ownerless?: boolean;
  sidebarClosed?: boolean;
  detailVersion?: "same" | "changed" | "missing" | "script";
};

export const workflowsPanelSession = "ses_workflows_panel";
export const workflowsPanelSaved: SavedWorkflow = {
  name: "release-notes",
  description: "Summarize changes for the release",
  phases: ["Read", "Write"],
};
export const workflowsPanelWithArgs: SavedWorkflow = {
  ...workflowsPanelSaved,
  args: { tag: { type: "string", required: true, description: "Release tag" } },
};
const moment = 1700000000000;

function run(id: string, directory: string, overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id, directory, name: id === "own" ? "Release notes" : "Review changes", description: "Review files",
    parentSessionId: workflowsPanelSession, state: "completed", version: 1, attempt: 1, createdAt: moment,
    startedAt: moment, endedAt: moment + 6000, currentPhase: null, phases: [], agents: [], steps: [], questions: [], logs: [],
    ...overrides,
  };
}

function state(name: string, overrides: Partial<WorkflowsPanelState> = {}): WorkflowsPanelState {
  const directory = `/workspace/${name}`;
  return {
    id: `workflows-panel-${name}`, directory, runs: [run("own", directory, { savedName: workflowsPanelSaved.name })],
    saved: [workflowsPanelSaved], screen: { kind: "run" }, width: 760, height: 410, direction: "ltr", shown: true, ...overrides,
  };
}

const empty = state("empty", { runs: [], saved: [], width: 390 });
const wide = state("wide");
const approvalDirectory = "/workspace/approval";
const questionDirectory = "/workspace/question";
const savedScreen = { kind: "saved", name: workflowsPanelSaved.name } satisfies WorkflowPanelScreen;
export const workflowsPanelStates = [
  state("disabled", { shown: false, runs: [], saved: [], width: 390 }),
  empty,
  wide,
  state("wide-closed", { sidebarClosed: true }),
  state("narrow", { width: 390 }),
  state("mobile", { mobile: true, width: 720 }),
  state("list", { screen: { kind: "list" }, width: 390 }),
  state("saved-list-fallback", { runs: [], width: 390 }),
  state("saved", { screen: savedScreen, width: 480 }),
  state("saved-ownerless", { screen: savedScreen, ownerless: true, width: 480, saved: [workflowsPanelWithArgs] }),
  state("saved-missing", { screen: { kind: "saved", name: "missing" }, width: 420 }),
  state("new", { ...empty, id: "workflows-panel-new", directory: "/workspace/new", screen: { kind: "new", edit: null } }),
  state("edit", { width: 600, screen: { kind: "new", edit: workflowsPanelSaved.name } }),
  state("empty-no-directory", { directory: null, width: 390, runs: [], saved: [], screen: { kind: "new", edit: null } }),
  state("approval", { width: 510, runs: [run("approval-run", approvalDirectory, { state: "awaiting-approval", startedAt: undefined, endedAt: undefined })] }),
  state("question", { width: 510, runs: [run("question-run", questionDirectory, { state: "waiting", endedAt: undefined,
    questions: [{ key: "scope", question: "Which changes should I include?", askedAt: moment, phase: null, choices: ["All", "Only docs"] }],
  })] }),
  state("run-again-same", { width: 510, detailVersion: "same", saved: [workflowsPanelWithArgs] }),
  state("run-again-changed", { width: 510, detailVersion: "changed", saved: [workflowsPanelWithArgs] }),
  state("run-again-missing", { width: 510, detailVersion: "missing" }),
  state("run-again-script", { width: 510, detailVersion: "script", ownerless: true }),
  state("rtl", { width: 390, direction: "rtl", saved: [{ ...workflowsPanelSaved, description: "ملاحظات الإصدار" }], screen: savedScreen }),
];

export function workflowsPanelFixtureState(selected?: string) {
  return workflowsPanelStates.find(({ id }) => id === selected) ?? wide;
}

export function workflowsPanelDetail(state: WorkflowsPanelState, runId: string): WorkflowRunDetail {
  const version = state.detailVersion;
  return workflowRunDetailSchema.parse({
    runId, logs: [], script: "return [];", args: { tag: "v1" },
    saved: version && version !== "script" ? { name: workflowsPanelSaved.name, status: version, path: ".openchamber/workflows/release-notes.js" } : null,
  });
}
