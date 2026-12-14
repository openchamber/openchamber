import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";
import type { Part, Session } from "@/lib/opencode/model";
import type { WorkflowRun } from "@/lib/workflows/model";

export const APPROVALS_UNIT = "pending-workflow-approvals";
export const SESSION = "ses_workflow_approvals_fixture";
export const CHILD = "ses_workflow_approvals_child";
export const OTHER = "ses_workflow_approvals_other";
export const DIRECTORY = "/project";
export const STEP = "msg_live_step";

export const runOf = (id: string): WorkflowRun => ({
  id, parentSessionId: SESSION, directory: DIRECTORY, name: `Workflow ${id}`, description: "Review files",
  state: "awaiting-approval", attempt: 0, createdAt: 1, currentPhase: null, phases: [], agents: [], steps: [], questions: [], logs: [],
});
export const proposed = (id: string, messageID = STEP): Part => ({
  type: "tool", tool: "openchamber_workflow", id, callID: id, sessionID: SESSION, messageID,
  state: { status: "completed", input: { action: "workflow.run" }, output: JSON.stringify({ ok: true, action: "workflow.run", data: { runId: id } }), time: { start: 1, end: 2 } },
});
export const textPart: Part = { type: "text", id: "text-1", sessionID: SESSION, messageID: STEP, text: "Preparing approval" };
export const message = (parts: ChatMessageEntry["parts"]): ChatMessageEntry => ({
  info: { id: STEP, sessionID: SESSION, role: "assistant", agent: "build", modelID: "model", providerID: "provider", time: { created: 2 } },
  parts,
});
export const childSession: Session = {
  id: CHILD, parentID: SESSION, projectID: "p", directory: DIRECTORY, title: "Supporting research", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 2 },
  metadata: { openchamber: { kind: "operator-child", parentID: SESSION } },
};
export const childRun: WorkflowRun = { ...runOf("child"), parentSessionId: CHILD };
const question = { key: "scope", question: "Which section?", choices: ["API", "Docs"], phase: null, askedAt: 2 };
const chatQuestion: WorkflowRun = { ...runOf("chat-question"), state: "waiting", questions: [question] };
const panelQuestion: WorkflowRun = { ...chatQuestion, ...runOf("panel-question"), state: "waiting", questions: [question], origin: "panel" };
const answered: WorkflowRun = { ...chatQuestion, ...runOf("answered"), state: "waiting", questions: [{ ...question, answer: { choice: "Docs", note: "" } }] };

export type ApprovalState = {
  id: string;
  runs: readonly WorkflowRun[];
  messages?: readonly ChatMessageEntry[];
  liveParts?: Part[];
  vscode?: boolean;
  locale?: "ar" | "uk";
  width?: number;
  child?: boolean;
  interactive?: boolean;
};

const pending = [runOf("first"), runOf("second")];
const prefix = APPROVALS_UNIT;
export const approvalStates: readonly ApprovalState[] = [
  { id: prefix, runs: pending },
  { id: `${prefix}-empty`, runs: [] },
  { id: `${prefix}-one-missing`, runs: pending, messages: [message([proposed("first")])] },
  { id: `${prefix}-all-deduplicated`, runs: pending, messages: [message([proposed("first"), proposed("second")])] },
  { id: `${prefix}-live-parts`, runs: pending, messages: [message([textPart])], liveParts: [textPart, proposed("first")] },
  { id: `${prefix}-empty-live-fallback`, runs: pending, messages: [message([proposed("first")])], liveParts: [] },
  { id: `${prefix}-chat-question`, runs: [chatQuestion] },
  { id: `${prefix}-panel-question`, runs: [panelQuestion] },
  { id: `${prefix}-vscode-question`, runs: [panelQuestion], vscode: true },
  { id: `${prefix}-answered`, runs: [answered] },
  { id: `${prefix}-declined`, runs: [{ ...runOf("declined"), state: "declined" }] },
  { id: `${prefix}-child`, runs: [], child: true },
  { id: `${prefix}-narrow`, runs: pending, width: 300 },
  { id: `${prefix}-rtl`, runs: pending, locale: "ar" },
  { id: `${prefix}-uk`, runs: pending, locale: "uk" },
  { id: `${prefix}-live-transition`, runs: pending, messages: [message([textPart])], interactive: true },
];

export function approvalState(id: string | null | undefined): ApprovalState {
  return approvalStates.find((state) => state.id === id) ?? approvalStates[0];
}
