import { useCallback, useEffect, useRef } from "react";

import { useSessionUIStore } from "@/sync/session-ui-store";

type ComposerAbortTarget = { sessionId: string | null; working: boolean };
type Options = {
  isBlocked: () => boolean;
  resolveTarget: () => ComposerAbortTarget;
  abort: (sessionId: string) => void;
};
type ComposerKeyEvent = {
  key: string;
  fromComposer: boolean;
  defaultPrevented?: boolean;
  composing?: boolean;
  preventDefault: () => void;
};

const PRIME_MS = 3000;

export function useComposerAbortEscape(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const pending = useRef<{ sessionId: string; expires: number; timeout: ReturnType<typeof setTimeout> } | null>(null);

  const reset = useCallback(() => {
    const previous = pending.current;
    pending.current = null;
    if (!previous) return;
    clearTimeout(previous.timeout);
    const store = useSessionUIStore.getState();
    if (store.abortPromptSessionId === previous.sessionId && store.abortPromptExpiresAt === previous.expires) {
      store.clearAbortPrompt();
    }
  }, []);

  const handleKeyDown = useCallback((event: ComposerKeyEvent) => {
    if (event.key !== "Escape") return;
    if (!event.fromComposer || event.defaultPrevented || event.composing || latest.current.isBlocked()) {
      reset();
      return;
    }
    const { sessionId, working } = latest.current.resolveTarget();
    if (!sessionId || !working) {
      reset();
      return;
    }
    const previous = pending.current;
    const store = useSessionUIStore.getState();
    const now = Date.now();
    const confirmed = previous?.sessionId === sessionId && now < previous.expires
      && store.abortPromptSessionId === sessionId && store.abortPromptExpiresAt === previous.expires;
    reset();
    event.preventDefault();
    if (confirmed) {
      latest.current.abort(sessionId);
      return;
    }
    const expires = store.armAbortPrompt(PRIME_MS, sessionId) ?? now + PRIME_MS;
    pending.current = { sessionId, expires, timeout: setTimeout(reset, Math.max(0, expires - Date.now())) };
  }, [reset]);

  useEffect(() => reset, [reset]);
  return { handleKeyDown, reset };
}
