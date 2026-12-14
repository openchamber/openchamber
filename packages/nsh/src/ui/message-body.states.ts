import type { MessageBodyProps } from "@/components/chat/message/body/messageBodyProps";
import type { Part } from "@/lib/opencode/model";

export type MessageBodyScenario = "user" | "actions" | "pending" | "pending-actions" | "touch-actions" | "assistant" | "provider-icon" | "provider-fallback" | "reasoning" | "ended-reasoning" | "long-user" | "quotes" | "commented-quote";

const noop = () => {};
export const messageTime = 1_700_000_000_000;

function state(scenario: MessageBodyScenario, width = 500, direction: "ltr" | "rtl" = "ltr") {
  const actions = scenario.endsWith("actions");
  const pending = scenario.startsWith("pending");
  const isUser = actions || pending || ["user", "long-user", "quotes", "commented-quote"].includes(scenario);
  const reasoning = scenario === "reasoning" || scenario === "ended-reasoning";
  const footer = scenario === "provider-icon" || scenario === "provider-fallback";
  const id = `message-body-${scenario}${direction === "rtl" ? "-rtl" : ""}`;
  let parts: Part[] = [];
  if (reasoning) parts = [{ id: `${id}-reason`, sessionID: "fixture", messageID: id, type: "reasoning", text: "", time: scenario === "reasoning" ? { start: 0 } : { start: 0, end: 1 } }];
  else if (!footer) parts = [{
    id: `${id}-text`, sessionID: "fixture", messageID: id, type: "text",
    text: scenario === "long-user" || scenario === "commented-quote" ? Array.from({ length: 20 }, (_, index) => `Example line ${index + 1} in a long prompt.`).join(" ") :
      direction === "rtl" ? "هذا نص طويل للمقارنة بين الرسائل" : isUser ? "Show the current project." : "The current project is ready.",
  }];
  if (scenario === "quotes" || scenario === "commented-quote") {
    const quotes = Array.from({ length: scenario === "quotes" ? 3 : 1 }, (_, index): Part => ({
      id: `${id}-quote-${index}`, sessionID: "fixture", messageID: id, type: "text", text: "quoted",
      metadata: { openchamberContext: { kind: "chat-quote", quote: "An earlier message", text: scenario === "commented-quote" ? "Why this one?" : "" } },
    }));
    parts = [...quotes, ...parts];
  }
  const props: MessageBodyProps = {
    messageId: id, sessionId: "fixture", parts, isUser, isPending: pending,
    isMessageCompleted: !reasoning, messageFinish: reasoning ? undefined : "stop",
    messageCreatedAt: messageTime, messageCompletedAt: reasoning ? undefined : messageTime + 1000,
    isMobile: false, hasTouchInput: scenario === "touch-actions" ? true : undefined,
    copiedCode: null, onCopyCode: noop, expandedTools: new Set(), onToggleTool: noop, onShowPopup: noop,
    streamPhase: reasoning ? "streaming" : "completed", allowAnimation: false, hasTextContent: !reasoning,
    userMessagePart: actions ? "actions" : "bubble",
    showReasoningTraces: reasoning,
    onCopyMessage: noop, onRevert: pending ? undefined : noop,
    footerProviderID: footer ? "sharellm" : undefined, footerModelName: footer ? "Test model" : undefined, footerAgentName: footer ? "build" : undefined,
    turnGroupingContext: { turnId: id, isFirstAssistantInTurn: true, isLastAssistantInTurn: true, isLatestTurn: true, isWorking: reasoning, hasTools: false, hasReasoning: reasoning },
  };
  return { id, width, direction, scenario, props };
}

export const messageBodyStates = [
  state("user"), state("actions"), state("pending"), state("pending-actions"), state("touch-actions"), state("assistant"), state("provider-icon"), state("provider-fallback"),
  state("reasoning"), state("ended-reasoning"), state("long-user", 280), state("quotes"), state("commented-quote", 280), state("user", 230, "rtl"),
];
export const messageBodyStateOf = (id: string) => messageBodyStates.find((state) => state.id === id) ?? messageBodyStates[0]!;
