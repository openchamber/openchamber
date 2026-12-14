import type { AssistantMessage, FilePart, Message, Part } from "@/lib/opencode/model";
import type { TurnGroupingContext } from "@/components/chat/lib/turns/types";
import type { StreamPhase } from "@/components/chat/message/types";

export const messageSession = "message-session";
export const messageDirectory = "/message-fixture";
export const created = 1_700_000_000_000;
export const promptText = "Review the release notes.";
export const answerText = "The release notes are ready.";
const time = { created, completed: created + 2500 };
type Entry = { info: Message; parts: Part[] };
const text = (messageID: string, content: string): Part => ({
  type: "text", id: `${messageID}-text`, messageID, sessionID: messageSession, text: content,
});
const user = (id: string, content: string): Entry => ({
  info: { id, sessionID: messageSession, role: "user", time: { created } }, parts: [text(id, content)],
});
const assistant = (id: string, partial: Partial<AssistantMessage> = {}, parts = [text(id, answerText)]): Entry => ({
  info: { id, sessionID: messageSession, role: "assistant", agent: "build", providerID: "fixture", modelID: "fixture-model", time, finish: "stop", ...partial },
  parts,
});
const prompt = user("prompt", promptText);
const answer = assistant("answer");
const failure = assistant("failure", { error: { type: "APIError", message: "Provider is temporarily unavailable" }, finish: "error" });
const pending: Entry = {
  ...prompt, info: { id: "prompt", sessionID: messageSession, role: "user", time: { created }, pending: true, steer: true },
};
const source: Entry = {
  info: { id: "origin", sessionID: messageSession, role: "user", time: { created }, metadata: { openchamber: { promptedBy: { sessionID: "source-session", title: "Release notes draft" } } } },
  parts: [],
};
const image: FilePart = {
  id: "image", messageID: "prompt", sessionID: messageSession, type: "file", filename: "preview.png", mime: "image/png",
  url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGfQAAAAASUVORK5CYII=",
};
const withImage: Entry = { ...prompt, parts: [image, text("prompt", "See [preview.png].")] };
const reasoning: Part = { type: "reasoning", id: "answer-reasoning", sessionID: messageSession, messageID: "answer", text: "Check the changes against the release branch.", time: { start: created } };
const inProgress = assistant("answer", { time: { created }, finish: undefined }, [reasoning, text("answer", answerText)]);
const grouped: TurnGroupingContext = {
  turnId: "turn", headerMessageId: "answer", isFirstAssistantInTurn: true, isLastAssistantInTurn: true,
  isLatestTurn: true, hasTools: false, hasReasoning: false, isWorking: false,
  earlierAssistantText: ["I checked the draft."],
};

export type ChatMessageState = {
  id: string;
  entry: Entry;
  next?: Entry;
  group?: TurnGroupingContext;
  mobile?: boolean;
  animate?: boolean;
  selected?: boolean;
  peek?: boolean;
  wait?: boolean;
  cached?: boolean;
  hideReasoning?: boolean;
  activePhase?: StreamPhase;
  rtl?: boolean;
  width?: number;
};
const states: readonly ChatMessageState[] = [
  { id: "base", entry: prompt },
  { id: "animated", entry: prompt, animate: true },
  { id: "assistant", entry: answer },
  { id: "assistant-grouped", entry: answer, group: grouped },
  { id: "assistant-no-header", entry: answer, group: { ...grouped, headerMessageId: "earlier", isFirstAssistantInTurn: false } },
  { id: "assistant-error", entry: failure },
  { id: "superseded-error", entry: failure, next: answer },
  { id: "assistant-streaming", entry: inProgress, group: { ...grouped, isWorking: true }, activePhase: "streaming" },
  { id: "assistant-cooldown", entry: inProgress, group: { ...grouped, isWorking: true }, activePhase: "cooldown" },
  { id: "reasoning-hidden", entry: inProgress, hideReasoning: true },
  { id: "empty-user", entry: user("empty", "  ") },
  { id: "prompt-origin", entry: source },
  { id: "assistant-before-hidden", entry: answer, next: user("empty", "") },
  { id: "waiting", entry: pending, wait: true },
  { id: "waiting-grace", entry: { ...pending, info: { ...pending.info, time: { created: Date.now() } } } },
  { id: "cached", entry: prompt, cached: true },
  { id: "selected", entry: prompt, selected: true },
  { id: "peek", entry: prompt, peek: true },
  { id: "image-preview", entry: withImage },
  { id: "mobile", entry: prompt, width: 340, mobile: true },
  { id: "rtl", entry: user("rtl", "راجع ملاحظات الإصدار قبل النشر"), rtl: true, width: 330 },
];
export const chatMessageState = (name: string) => states.find((state) => state.id === name) ?? states[0];
