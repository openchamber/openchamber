import type { Message, Part } from "@/lib/opencode/model";

type Options = {
  session?: boolean;
  draft?: boolean;
  pinned?: boolean;
  mobile?: boolean;
  mini?: boolean;
  expanded?: boolean;
  hydration?: boolean;
  error?: boolean;
  auth?: boolean;
  transcript?: boolean;
  working?: boolean;
  readOnly?: boolean;
  timeline?: boolean;
  initError?: boolean;
  auto?: boolean;
  width?: number;
  rtl?: boolean;
};

const state = (name: string, options: Options = {}) => ({
  id: `chat-container-${name}`, width: options.width ?? 760, height: 660,
  direction: options.rtl ? "rtl" as const : "ltr" as const, options,
});

export const chatContainerStates = [
  state("empty"),
  state("auto-draft", { auto: true }),
  state("initial-error", { auto: true, initError: true }),
  state("desktop-draft", { draft: true }),
  state("mobile-draft", { draft: true, mobile: true, width: 390 }),
  state("mini-draft", { draft: true, mini: true, width: 390 }),
  state("expanded-draft", { draft: true, expanded: true }),
  state("session-empty", { session: true }),
  state("hydrating", { session: true, hydration: true }),
  state("hydrating-expanded", { session: true, hydration: true, expanded: true }),
  state("load-error", { session: true, hydration: true, error: true }),
  state("auth-error", { session: true, hydration: true, error: true, auth: true }),
  state("transcript", { session: true, transcript: true }),
  state("working", { session: true, transcript: true, working: true }),
  state("pinned", { session: true, pinned: true, transcript: true }),
  state("read-only", { session: true, transcript: true, readOnly: true }),
  state("timeline", { session: true, transcript: true, timeline: true }),
  state("narrow", { session: true, transcript: true, width: 310 }),
  state("rtl", { session: true, transcript: true, width: 390, rtl: true }),
];

export const chatDirectory = "/fixture/chat";
export const chatSessionId = "ses_chat";
export const chatMessage: Message = {
  id: "msg_chat", sessionID: chatSessionId, role: "user", time: { created: 1 },
};
export const chatPart: Part = {
  id: "prt_chat", sessionID: chatSessionId, messageID: chatMessage.id,
  type: "text", text: "Перевір, чи всі зміни в документації збереглися.",
};
