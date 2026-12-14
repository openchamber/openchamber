import type { AssistantMessage, Message, Part } from "@/lib/opencode/model";
import type { RetryOverlay } from "@/components/chat/timeline/types";

export const messageListSession = "message-list-session";
export const messageListDirectory = "/message-list-fixture";
export const messageListHeaderText = "Earlier messages";
export const messageListFooterText = "End of transcript";
export const messageListRetryText = "Provider is overloaded, retrying in 5s";
const created = 1_700_000_000_000;

type Entry = { info: Message; parts: Part[] };

const text = (messageID: string, content: string): Part => ({
  type: "text", id: `${messageID}-text`, messageID, sessionID: messageListSession, text: content,
});
const user = (id: string, content: string, at: number): Entry => ({
  info: { id, sessionID: messageListSession, role: "user", time: { created: created + at } },
  parts: [text(id, content)],
});
const assistant = (id: string, content: string, at: number, partial: Partial<AssistantMessage> = {}): Entry => ({
  info: {
    id, sessionID: messageListSession, role: "assistant", agent: "build", providerID: "fixture", modelID: "fixture-model",
    time: { created: created + at, completed: created + at + 2000 }, finish: "stop", ...partial,
  },
  parts: [text(id, content)],
});

const conversation: Entry[] = [
  user("u1", "Review the release notes.", 0),
  assistant("a1", "The release notes are ready.", 1000),
  user("u2", "Add the migration steps.", 5000),
  assistant("a2", "Added three migration steps under Upgrading.", 6000),
];

const longAnswer = Array.from({ length: 14 }, (_, line) => `Step ${line + 1}: check the release branch, rebuild the package and compare the notes with the tag.`).join("\n\n");
const long: Entry[] = [
  user("u1", "Walk me through the release checklist in detail, one step per paragraph, with every check spelled out.", 0),
  assistant("a1", longAnswer, 1000),
  user("u2", "Now the rollback plan.", 5000),
  assistant("a2", longAnswer, 6000),
];

const working: Entry[] = [
  ...conversation.slice(0, 3),
  assistant("a2", "Adding the migration steps", 6000, { time: { created: created + 6000 }, finish: undefined }),
];

const rtl: Entry[] = [
  user("u1", "راجع ملاحظات الإصدار قبل النشر", 0),
  assistant("a1", "ملاحظات الإصدار جاهزة للمراجعة النهائية.", 1000),
];

export type MessageListState = {
  id: string;
  messages: Entry[];
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  working?: boolean;
  streamingId?: string;
  retry?: RetryOverlay;
  sticky?: boolean;
  header?: boolean;
  footer?: boolean;
  released?: boolean;
};

export const messageListStates: readonly MessageListState[] = [
  { id: "message-list-conversation", messages: conversation, width: 680, height: 480, direction: "ltr", header: true, footer: true },
  { id: "message-list-empty", messages: [], width: 680, height: 240, direction: "ltr", header: true, footer: true },
  { id: "message-list-working", messages: working, width: 680, height: 480, direction: "ltr", working: true, streamingId: "a2" },
  {
    id: "message-list-retry", messages: conversation.slice(0, 3), width: 680, height: 480, direction: "ltr", working: true,
    retry: { sessionId: messageListSession, lastIdleAt: null, notice: { message: messageListRetryText, confirmedAt: created + 7000 } },
  },
  { id: "message-list-no-sticky", messages: long, width: 680, height: 480, direction: "ltr", sticky: false },
  { id: "message-list-long", messages: long, width: 680, height: 480, direction: "ltr", footer: true },
  { id: "message-list-released", messages: long, width: 680, height: 480, direction: "ltr", released: true },
  { id: "message-list-narrow", messages: conversation, width: 340, height: 480, direction: "ltr" },
  { id: "message-list-rtl", messages: rtl, width: 360, height: 360, direction: "rtl", locale: "ar" },
];

export const messageListState = (name: string) => messageListStates.find((state) => state.id === name) ?? messageListStates[0];
