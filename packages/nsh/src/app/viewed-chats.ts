import { effect, untracked, type Accessor } from "nsh";

import { markSessionViewed } from "@/sync/notification-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { setExternallyViewedSession } from "@/sync/viewed-sessions";

const RECHECK_MS = 10_000;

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
