import type { MessageSlice } from "@/components/chat/lib/turns/timelineRows";
import type { MessageBodyProps } from "@/components/chat/message/body/messageBodyProps";
import type { Part } from "@/lib/opencode/model";

type Options = {
  footer?: boolean;
  error?: "short" | "long" | "details";
  slice?: "start" | "end";
  empty?: boolean;
  attachment?: boolean;
  reasoning?: boolean;
  traces?: boolean;
  streaming?: boolean;
  split?: boolean;
  surface?: "mini-chat" | "peek";
  touch?: boolean;
  mobile?: boolean;
  width?: number;
  rtl?: boolean;
};

const state = (name: string, options: Options = {}) => ({
  id: `assistant-message-body-${name}`, options, width: options.width ?? 580, direction: options.rtl ? "rtl" as const : "ltr" as const,
});
export const assistantMessageBodyStates = [
  state("text"),
  state("empty", { empty: true }),
  state("streaming", { streaming: true }),
  state("attachment", { attachment: true }),
  state("reasoning-visible", { reasoning: true, traces: true }),
  state("reasoning-hidden", { reasoning: true }),
  state("split-actions", { split: true }),
  state("desktop-footer", { footer: true }),
  state("touch-footer", { footer: true, touch: true }),
  state("mobile-footer", { footer: true, mobile: true, width: 380 }),
  state("mini-footer", { footer: true, surface: "mini-chat", width: 380 }),
  state("peek-hides-footer", { footer: true, split: true, surface: "peek" }),
  state("short-error", { error: "short" }),
  state("long-error", { error: "long" }),
  state("error-details", { error: "details", footer: true }),
  state("slice-start", { slice: "start", footer: true, error: "details", attachment: true }),
  state("slice-end", { slice: "end", footer: true, error: "details", attachment: true }),
  state("narrow", { footer: true, width: 260 }),
  state("rtl", { footer: true, rtl: true, width: 430 }),
];

export const assistantMessageText = "Результати перевірки документації готові.";
const basePart = { sessionID: "ses_fixture", messageID: "msg_fixture" };
const textPartId = "prt_message";
const noop = () => undefined;

export const assistantSlice = (options: Options): MessageSlice | null => {
  if (!options.slice) return null;
  const cut = { partId: textPartId, offset: 10 };
  return options.slice === "start" ? { to: cut, index: 0, count: 2 } : { from: cut, index: 1, count: 2 };
};

export function assistantMessageProps(options: Options): Omit<MessageBodyProps, "isUser" | "extraActions"> {
  const parts: Part[] = [{ ...basePart, id: textPartId, type: "text", text: options.empty ? " \n" : assistantMessageText }];
  if (options.reasoning) parts.unshift({ ...basePart, id: "prt_reasoning", type: "reasoning", text: "Check the source first.", time: { start: 1, end: 2 } });
  if (options.attachment) parts.push({ ...basePart, id: "prt_attachment", type: "file", filename: "report.txt", mime: "text/plain", url: "data:text/plain,Report" });
  const error = options.error === "long" ? "A request failed. The server sent this diagnostic.\n".repeat(55)
    : options.error ? "The request failed." : undefined;
  return {
    sessionId: basePart.sessionID, messageId: basePart.messageID, parts, isMessageCompleted: !options.streaming,
    messageFinish: options.error ? "error" : options.streaming ? undefined : "stop",
    isMobile: options.mobile ?? false, hasTouchInput: options.touch ?? options.mobile, copiedCode: null,
    onCopyCode: noop, onToggleTool: noop, onShowPopup: noop, expandedTools: new Set(), streamPhase: options.streaming ? "streaming" : "completed",
    allowAnimation: false, hasTextContent: !options.empty, showReasoningTraces: options.traces,
    onCopyMessage: noop, onCopyTurn: async () => true, onCopyLink: noop,
    errorMessage: error, errorResponseBody: options.error === "details" ? '{"error":"Fixture response"}' : undefined,
    footerModelName: options.footer ? "A long fixture model name" : undefined, footerAgentName: options.footer ? "build" : undefined,
    footerVariant: options.footer ? "high" : undefined,
    turnGroupingContext: options.footer ? {
      turnId: "turn_fixture", isFirstAssistantInTurn: true, isLastAssistantInTurn: true, isLatestTurn: true, isWorking: false,
      hasTools: false, hasReasoning: Boolean(options.reasoning), opensAnswerText: true,
    } : undefined,
  };
}
