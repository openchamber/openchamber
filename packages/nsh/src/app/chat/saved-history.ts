import { cleanup, effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import { useAuthSessionStore } from "@/lib/runtime-auth-expiry";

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
    if (!sessionId || opened() !== sessionId) return;
    void persisted.seed(sessionId, () => input.sessionId() === sessionId && opened() === sessionId);
  });
}

export function createSessionLoadState(input: { data: ChatData; loaded: Accessor<boolean>; sessionId: () => string | null }) {
  const { data, loaded } = input;
  const failed = memo(() => !loaded() && data.opened().failed === true && data.opened().session === input.sessionId());
  const authState = select(useAuthSessionStore, (state) => state.state);
  const retrySessionLoad = () => {
    const sessionId = input.sessionId();
    if (sessionId) data.openSession(sessionId);
  };
  let wasExpired = false;
  effect(() => {
    const expired = authState() !== "ok";
    if (wasExpired && !expired && untracked(failed)) untracked(retrySessionLoad);
    wasExpired = expired;
  });
  return () => ({
    loadStatus: failed() ? "error" as const : loaded() ? "ready" as const : "loading" as const,
    authSessionExpired: authState() !== "ok",
    markReauthenticating: () => useAuthSessionStore.getState().markReauthenticating(),
    retrySessionLoad,
  });
}
