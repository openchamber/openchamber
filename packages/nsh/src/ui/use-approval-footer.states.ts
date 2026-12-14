import type { ChatMessageEntry, TurnRecord } from "@/components/chat/lib/turns/types";
import type { RenderEntry } from "@/components/chat/timeline/types";

type ApprovalFooterState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionKey: string;
  directory?: string;
  baseDisplayMessages: ChatMessageEntry[];
  trailingStreamingEntry?: RenderEntry;
  footer?: string;
};

const sessionKey = "ses_approval_footer_fixture";
export const approvalFooterDirectory = "/approval-footer-fixture";

const prompt: ChatMessageEntry = {
  info: { id: "msg_prompt", role: "user", sessionID: sessionKey, time: { created: 1 } },
  parts: [],
};

function assistant(id: string): ChatMessageEntry {
  return {
    info: { id, role: "assistant", sessionID: sessionKey, time: { created: 2 }, agent: "build", modelID: "model", providerID: "provider" },
    parts: [],
  };
}

const first = assistant("msg_first");
const second = assistant("msg_second");
const turn: TurnRecord = {
  turnId: prompt.info.id,
  userMessageId: prompt.info.id,
  userMessage: prompt,
  messages: [prompt, first, second].map((message, order) => ({
    messageId: message.info.id,
    role: message.info.role,
    message,
    order,
  })),
  assistantMessageIds: [first.info.id, second.info.id],
  assistantMessages: [first, second],
  activityParts: [],
  summary: {},
  hasTools: false,
  hasReasoning: false,
  stream: { isStreaming: true, isRetrying: false },
};

export const approvalFooterStates: readonly ApprovalFooterState[] = [
  { id: "use-approval-footer-empty", width: 480, direction: "ltr", sessionKey: "ses_approval_footer_empty", baseDisplayMessages: [] },
  {
    id: "use-approval-footer-idle", width: 760, direction: "ltr", sessionKey, directory: approvalFooterDirectory,
    baseDisplayMessages: [prompt, first],
    footer: "The transcript ends here. The next reply will appear below the messages you have already read.",
  },
  {
    id: "use-approval-footer-turn", width: 480, direction: "ltr", sessionKey, directory: approvalFooterDirectory,
    baseDisplayMessages: [prompt, first, second], trailingStreamingEntry: { kind: "turn", key: "turn:msg_prompt", turn, isLastTurn: true },
    footer: "The latest turn is still streaming.",
  },
  {
    id: "use-approval-footer-ungrouped", width: 220, direction: "ltr", sessionKey,
    baseDisplayMessages: [second], trailingStreamingEntry: { kind: "ungrouped", key: "msg:msg_second", message: second },
    footer: "One reply is streaming.",
  },
  {
    id: "use-approval-footer-rtl", width: 640, direction: "rtl", sessionKey, baseDisplayMessages: [],
    footer: "تنتهي المحادثة هنا. سيظهر الرد التالي أسفل الرسائل التي قرأتها بالفعل.",
  },
];
