import { effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo, select } from "../../state/bind";

export type SessionSyncInput = {
  nativeSession: Accessor<string | null>;
  nativeDirectory: Accessor<string | null>;
  openNative: (sessionId: string) => void;
};

export function reselectSession(sessionId: string, directory: string | null): boolean {
  const state = useSessionUIStore.getState();
  if (state.currentSessionId === sessionId) return false;
  void state.setCurrentSession(sessionId, directory);
  return true;
}

export function syncOpenSession(input: SessionSyncInput): void {
  const nativeSession = memo(input.nativeSession);
  let mirrored: string | null = null;
  effect(() => {
    const id = nativeSession();
    if (!id || id === mirrored) return;
    mirrored = id;
    untracked(() => {
      const state = useSessionUIStore.getState();
      if (state.newSessionDraft?.open || state.currentSessionId === id) return;
      void state.setCurrentSession(id, input.nativeDirectory() || null, { confirmedDirectory: true });
    });
  });
  const storeSession = select(useSessionUIStore, (state) => state.currentSessionId);
  let storeHeld: string | null = null;
  effect(() => {
    const id = storeSession();
    const released = storeHeld !== null && id === null;
    storeHeld = id;
    // A session the store lets go of (archived or deleted while open) leaves for the draft, as React's.
    if (released) {
      untracked(() => {
        const state = useSessionUIStore.getState();
        if (untracked(nativeSession) && !state.newSessionDraft?.open) state.openNewSessionDraft({ automatic: true });
      });
      return;
    }
    if (!id) return;
    mirrored = id;
    untracked(() => input.openNative(id));
  });
}
