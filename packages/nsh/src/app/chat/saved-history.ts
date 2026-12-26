import { cleanup, effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import { spaceIdOfLocation } from "@/lib/locations/location";
import { useAuthSessionStore } from "@/lib/runtime-auth-expiry";
import { isStoppedSpaceEntry, useSpacesStore } from "@/lib/spaces/spaces-store";

import { memo, select } from "../../state/bind";
import type { createTranscriptStore } from "../../stores/transcript";
import type { ChatData } from "./chat-data";

const CACHE_WRITE_DELAY_MS = 1000;

export function keepSavedHistory(input: {
  data: ChatData;
  transcript: ReturnType<typeof createTranscriptStore>;
  opened: Accessor<string>;
  loaded: Accessor<boolean>;
  sessionId: () => string | null;
  directory: () => string | null;
  findingPlace: Accessor<boolean>;
  needsHistory: Accessor<boolean>;
  onSavedCopy: (sessionId: string, saved: boolean) => void;
}): void {
  const { data, transcript, opened, loaded } = input;
  effect(() => {
    const sessionId = input.sessionId();
    const directory = input.directory();
    if (sessionId && directory && opened() === sessionId && data.opened().missing) void data.sessionMissing?.(sessionId, directory);
  });
  const persisted = data.persisted;
  if (!persisted) return;
  let pendingSave: { sessionId: string; timer: ReturnType<typeof setTimeout> } | null = null;
  const flushSave = () => {
    if (!pendingSave) return;
    const { sessionId, timer } = pendingSave;
    pendingSave = null;
    clearTimeout(timer);
    void persisted.save(sessionId);
  };
  effect(() => {
    const sessionId = input.sessionId();
    if (pendingSave?.sessionId !== sessionId) flushSave();
    if (!sessionId || !loaded() || data.opened().cacheOnly) return;
    transcript.rows();
    transcript.lastConversationMessage();
    transcript.busy();
    pendingSave ??= { sessionId, timer: setTimeout(flushSave, CACHE_WRITE_DELAY_MS) };
  });
  cleanup(flushSave);
  effect(() => {
    const sessionId = input.sessionId();
    if (!sessionId || !data.opened().cacheOnly || transcript.rows().length === 0) return;
    if (input.needsHistory()) {
      persisted.shown(sessionId);
      return;
    }
    if (input.findingPlace()) return;
    let drawn: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => { drawn = setTimeout(() => persisted.shown(sessionId), 0); });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(drawn);
    };
  });
  effect(() => {
    const sessionId = input.sessionId();
    if (!sessionId || opened() !== sessionId) return;
    void persisted.seed(sessionId, () => input.sessionId() === sessionId && opened() === sessionId)
      .then((saved) => input.onSavedCopy(sessionId, saved));
  });
}

export const selectSpaceStopped = (directory: () => string | null): Accessor<boolean> => select(useSpacesStore, (state) => {
  const spaceId = spaceIdOfLocation(directory());
  return spaceId !== null && isStoppedSpaceEntry(state.journey?.get(spaceId));
});

export function createSessionLoadState(input: { data: ChatData; loaded: Accessor<boolean>; spaceStopped: Accessor<boolean>; sessionId: () => string | null }) {
  const { data, loaded, spaceStopped } = input;
  const failed = memo(() => !loaded() && data.opened().failed === true && data.opened().session === input.sessionId());
  const authState = select(useAuthSessionStore, (state) => state.state);
  const retrySessionLoad = () => {
    const sessionId = input.sessionId();
    if (sessionId) data.openSession(sessionId);
  };
  let stoppedSession: string | null = null;
  effect(() => {
    const sessionId = input.sessionId();
    if (spaceStopped()) {
      stoppedSession = sessionId;
      return;
    }
    const started = stoppedSession === sessionId;
    stoppedSession = null;
    untracked(() => {
      const opened = data.opened();
      if (opened.session !== sessionId || (started && (!loaded() || opened.cacheOnly))) retrySessionLoad();
    });
  });
  let wasExpired = false;
  effect(() => {
    const expired = authState() !== "ok";
    if (wasExpired && !expired && untracked(failed)) untracked(retrySessionLoad);
    wasExpired = expired;
  });
  return () => ({
    spaceStopped: spaceStopped(),
    loadStatus: failed() ? "error" as const : loaded() ? "ready" as const : "loading" as const,
    authSessionExpired: authState() !== "ok",
    markReauthenticating: () => useAuthSessionStore.getState().markReauthenticating(),
    retrySessionLoad,
  });
}
