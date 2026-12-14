import type { BackgroundSubagentPhase } from "@/components/chat/message/parts/backgroundSubagentPart";
import type { ToolPart } from "@/lib/opencode/model";

export const directory = "/workspace";
export const childSession = "ses_child";
export const parentSession = "ses_parent";
const input = { description: "Look around", agent: "explore" };
const time = { start: 1_000, end: 63_000 };
const completed = {
  status: "completed", input, time, output: `<subagent sessionID="${childSession}" state="completed">\nFound two files\n</subagent>`,
  metadata: { sessionID: childSession },
} satisfies ToolPart["state"];
const running = { status: "running", input, time: { start: time.start } } satisfies ToolPart["state"];
const background = { ...completed, metadata: { ...completed.metadata, status: "running" } };
const failed = { status: "error", input, metadata: completed.metadata, error: "The subagent could not finish.", time } satisfies ToolPart["state"];

type FixtureState = {
  id: string;
  state: ToolPart["state"];
  child?: string;
  phase?: BackgroundSubagentPhase;
  stopped?: boolean;
  expanded?: boolean;
  infer?: boolean;
  narrow?: boolean;
  rtl?: boolean;
  failStop?: boolean;
};

const finished = (state: "completed" | "error" | "cancelled", output: string): BackgroundSubagentPhase => ({
  kind: "finished", run: { childSessionID: childSession, agent: "explore", state, description: input.description, output, reportedAt: 63_000 },
});

export const subagentToolPartContentStates: readonly FixtureState[] = [
  { id: "completed", state: completed, child: childSession },
  { id: "expanded", state: completed, child: childSession, expanded: true },
  { id: "openui", state: { ...completed, output: `<subagent sessionID="${childSession}" state="completed">\nPick one:\n\n\`\`\`openui\nroot = Stack([c])\nc = Card("Next step", [Button("Fix", "primary", "next")])\n\`\`\`\n</subagent>` }, child: childSession, expanded: true },
  { id: "pending", state: { status: "pending", input, raw: "" } },
  { id: "running-unlinked", state: running },
  { id: "running-inferred", state: running, child: childSession, infer: true },
  { id: "running-resumed", state: { ...running, input: { ...input, sessionID: childSession } }, child: childSession },
  { id: "running-linked", state: { ...running, metadata: completed.metadata }, child: childSession },
  { id: "stop-failure", state: { ...running, metadata: completed.metadata }, child: childSession, failStop: true },
  { id: "failed", state: failed, child: childSession },
  { id: "stopped", state: failed, child: childSession, stopped: true },
  { id: "background-running", state: background, child: childSession, phase: { kind: "running" } },
  { id: "background-unknown", state: background, child: childSession, phase: { kind: "unknown" } },
  { id: "background-completed", state: background, child: childSession, phase: finished("completed", "Done."), expanded: true },
  { id: "background-failed", state: background, child: childSession, phase: finished("error", "The background subagent failed.") },
  { id: "background-cancelled", state: background, child: childSession, phase: finished("cancelled", "The background subagent stopped.") },
  { id: "narrow-rtl", state: { ...completed, input: { ...input, description: "تفقّد الملفات التي تغيّرت في المشروع واكتب ملخصًا يشرح سبب كل تغيير" } }, child: childSession, narrow: true, rtl: true },
];

export const subagentPart = (state: FixtureState): ToolPart => ({
  id: "subagent-call", sessionID: parentSession, messageID: "parent-message", type: "tool", tool: "subagent",
  callID: "subagent-call", state: state.state,
});
