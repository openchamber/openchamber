import type { MessageSlice } from "@/components/chat/lib/turns/timelineRows";
import type { TurnGroupingContext } from "@/components/chat/lib/turns/types";
import type { Message, Metadata, Part, ToolInput, ToolPart } from "@/lib/opencode/model";
import type { SessionNotice } from "@/lib/opencode/session-notices";

export const assistantMessageId = "assistant-fixture";
export const assistantSessionId = "ses_assistant_fixture";
const base = { sessionID: assistantSessionId, messageID: assistantMessageId };
const time = { start: 1, end: 2 };
const text = (id: string, value: string): Part => ({ ...base, id, type: "text", text: value, time });
const tool = (id: string, name: string, input: ToolInput, output: string, metadata?: Metadata, timing = time): ToolPart => ({
  ...base, id, type: "tool", tool: name, callID: id, state: { status: "completed", input, output, time: timing, metadata },
});

export const notice: SessionNotice = {
  kind: "extension-wait", subject: "Timer", outcome: "fired", summary: "Elapsed", timerMinutes: 5, text: "Elapsed",
};
export const noticeMessage: Message = {
  id: "timer-fixture", sessionID: assistantSessionId, role: "synthetic", text: "Elapsed", time: { created: 1 },
};
export const reportMessage: Message = {
  id: "report-fixture", sessionID: assistantSessionId, role: "synthetic", time: { created: 1 },
  metadata: { source: "openchamber-session", sessionID: "ses_child", title: "Release review", state: "completed" },
  text: "<openchamber-session>\nRelease notes checked.\n</openchamber-session>",
};

export const parts: Part[] = [
  text("first", "PREFIX first observation"),
  { ...base, id: "thought", type: "reasoning", text: "Check the edge of the file list", time },
  { ...base, id: "blank-thought", type: "reasoning", text: " ", time },
  { ...base, id: "streaming-blank", type: "reasoning", text: "", time: { start: 1 } },
  tool("edit", "edit", { filePath: "/workspace/src/change.ts" }, "A preview result"),
  tool("read", "read", { filePath: "/workspace/src/long-file-name.ts" }, "Example read"),
  tool("hidden", "bash", { command: "printf 'hidden row'" }, "", undefined, { start: 2, end: 1 }),
  tool(`notice:${noticeMessage.id}`, "openchamber_session_notice", {}, ""),
  tool(`report:${reportMessage.id}`, "openchamber_session_report", {}, ""),
  tool("page", "openchamber_render", { title: "Release card", html: "<main><p>Release card body</p></main>" }, "", { openchamber: { ok: true } }),
  text("last", "Second observation and a final paragraph with enough words for the narrow frame."),
  text("after", "After the slice"),
];

export const grouping: TurnGroupingContext = {
  turnId: "fixture-turn", isFirstAssistantInTurn: true, isLastAssistantInTurn: true, isLatestTurn: true,
  opensAnswerText: true, hasTools: true, hasReasoning: true, isWorking: false,
};

type Sample = { id: string; width: number; dir: "ltr" | "rtl"; slice?: MessageSlice; streaming?: boolean };
export const assistantPartSamples: Sample[] = [
  { id: "assistant-all", width: 550, dir: "ltr" },
  { id: "assistant-slice", width: 310, dir: "rtl", slice: { index: 0, count: 2, from: { partId: "first", offset: 7 }, to: { partId: "last", offset: 18 } } },
  { id: "assistant-edge", width: 270, dir: "ltr", slice: { index: 0, count: 2, from: { partId: "thought", offset: 0 }, to: { partId: "edit", offset: 0 } } },
  { id: "assistant-stream", width: 350, dir: "ltr", streaming: true },
  { id: "assistant-missing-anchor", width: 220, dir: "ltr", slice: { index: 1, count: 2, from: { partId: "removed", offset: 0 } } },
];
