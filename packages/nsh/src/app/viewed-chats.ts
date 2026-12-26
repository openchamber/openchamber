import { effect, untracked, type Accessor } from "nsh";
import { z } from "zod";

import { markSessionViewed } from "@/sync/notification-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { setExternallyViewedSession } from "@/sync/viewed-sessions";

import { tellOtherWindows } from "../desktop";
import { getRuntimeKey } from "../state/runtime-switch";

const RECHECK_MS = 10_000;

const MINI_CHAT_VIEWED = "openchamber:mini-chat-viewed";
const viewedSchema = z.object({ sessionId: z.string(), directory: z.string(), viewed: z.boolean(), runtimeKey: z.string() });

export type ViewedChat = { sessionId: string; directory: string };

export function markOpenChatViewedOnFocus(): void {
  effect(() => {
    const onFocus = () => {
      const sessionId = useSessionUIStore.getState().currentSessionId;
      if (sessionId) markSessionViewed(sessionId);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  });
}

const pageAttended = () => document.visibilityState !== "hidden" && document.hasFocus();

export function tellViewedMiniChat(chat: Accessor<ViewedChat | null>): void {
  effect(() => {
    const shown = chat();
    if (!shown) return;
    const tell = (viewed: boolean) => tellOtherWindows(MINI_CHAT_VIEWED, { ...shown, viewed, runtimeKey: untracked(getRuntimeKey) });
    tell(true);
    const interval = setInterval(() => tell(true), RECHECK_MS);
    const leave = () => tell(false);
    window.addEventListener("openchamber:flush-persisted-state", leave);
    return () => {
      clearInterval(interval);
      window.removeEventListener("openchamber:flush-persisted-state", leave);
      leave();
    };
  });
}

export function followViewedMiniChats(): void {
  effect(() => {
    const onViewed = (event: Event) => {
      const chat = viewedSchema.safeParse(event instanceof CustomEvent ? event.detail : null);
      if (!chat.success) return;
      const { directory, sessionId, viewed, runtimeKey } = chat.data;
      if (runtimeKey !== untracked(getRuntimeKey)) return;
      if (viewed) markSessionViewed(sessionId);
      setExternallyViewedSession(directory, sessionId, viewed);
    };
    window.addEventListener(MINI_CHAT_VIEWED, onViewed);
    return () => window.removeEventListener(MINI_CHAT_VIEWED, onViewed);
  });
}

export function followViewedChat(chat: Accessor<ViewedChat | null>, attended: () => boolean = pageAttended): void {
  effect(() => {
    const shown = chat();
    if (!shown?.directory || !shown.sessionId) return;
    const { directory, sessionId } = shown;
    const check = () => {
      const viewed = untracked(attended);
      if (viewed) markSessionViewed(sessionId);
      setExternallyViewedSession(directory, sessionId, viewed);
    };
    untracked(check);
    const interval = setInterval(check, RECHECK_MS);
    window.addEventListener("focus", check);
    window.addEventListener("blur", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", check);
      window.removeEventListener("blur", check);
      document.removeEventListener("visibilitychange", check);
      setExternallyViewedSession(directory, sessionId, false);
    };
  });
}
