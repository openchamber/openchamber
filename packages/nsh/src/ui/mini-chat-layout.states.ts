import type { SessionContextUsage } from "@/stores/types/sessionTypes";

export type MiniChatLayoutState = {
  id: string;
  width: number;
  direction?: "rtl";
  mode: "session" | "draft";
  unavailable?: boolean;
  autoOpenDraft?: boolean;
  draftTarget?: "project" | "chat";
  window?: "windows" | "mac15" | "mac26";
  side?: "left" | "right";
  session?: "titled" | "blank";
  usage?: "measured" | "compacted";
  pinFails?: boolean;
  focusFails?: boolean;
  unpinned?: boolean;
};

export const miniChatLayoutStates: readonly MiniChatLayoutState[] = [
  { id: "base", mode: "session", unavailable: true, width: 430 },
  { id: "ready-draft", mode: "draft", autoOpenDraft: true, draftTarget: "chat", width: 430 },
  { id: "project-draft", mode: "draft", unavailable: true, draftTarget: "project", width: 430 },
  { id: "chat-draft", mode: "draft", unavailable: true, draftTarget: "chat", width: 430 },
  { id: "session", mode: "session", unavailable: true, session: "titled", usage: "measured", width: 430 },
  { id: "compacted", mode: "session", unavailable: true, session: "titled", usage: "compacted", width: 430 },
  { id: "blank-title", mode: "session", unavailable: true, session: "blank", width: 430 },
  { id: "narrow", mode: "session", unavailable: true, session: "titled", width: 260 },
  { id: "mac15", mode: "session", unavailable: true, window: "mac15", width: 430 },
  { id: "mac26", mode: "session", unavailable: true, window: "mac26", width: 430 },
  { id: "linux", mode: "session", unavailable: true, width: 430 },
  { id: "windows-start", mode: "session", unavailable: true, window: "windows", side: "left", width: 520 },
  { id: "windows-end", mode: "session", unavailable: true, window: "windows", side: "right", width: 520 },
  { id: "rtl", mode: "session", unavailable: true, session: "titled", window: "windows", side: "right", direction: "rtl", width: 520 },
  { id: "unpinned", mode: "session", unavailable: true, unpinned: true, width: 430 },
  { id: "pin-failure", mode: "session", unavailable: true, pinFails: true, width: 430 },
  { id: "focus-failure", mode: "session", unavailable: true, focusFails: true, width: 430 },
];
export const miniChatHeight = 380;
export const miniChatDirectory = "/fixture/mini-chat";
export const miniChatProject = { id: "project-mini", label: "Майстерня", path: miniChatDirectory };
export const miniChatSessionID = "ses_mini_chat";
export const miniChatTitle = "  Перевірити дуже довгу назву сесії у вузькому вікні  ";
export const miniChatUsage = (state: MiniChatLayoutState): SessionContextUsage | null => {
  const limits = { contextLimit: 0, thresholdLimit: 200_000 };
  if (state.usage === "compacted") return { ...limits, state: "compacted" };
  return state.usage === "measured" ? { ...limits, state: "measured", totalTokens: 1200, percentage: 0 } : null;
};
