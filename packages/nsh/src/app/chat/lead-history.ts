import { effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import type { createTranscriptStore } from "../../stores/transcript";

export function followLeadChat(input: {
  transcript: ReturnType<typeof createTranscriptStore>;
  sessionId: () => string | null;
  working: Accessor<boolean>;
  active: Accessor<boolean>;
  hasOlder: Accessor<boolean>;
  loadingOlder: Accessor<boolean>;
  loadOlder: (sessionId: string) => Promise<void>;
}) {
  let pageAskedFor: string | null = null;
  effect(() => {
    const sessionId = input.sessionId();
    if (!sessionId || !input.active() || input.transcript.lead()?.hasHuman !== false || !input.hasOlder() || input.loadingOlder()) return;
    const page = `${sessionId}\n${input.transcript.firstMessageId()}`;
    if (page === pageAskedFor) return;
    pageAskedFor = page;
    untracked(() => void input.loadOlder(sessionId).catch((error) => console.warn("[history] Could not load older messages:", error)));
  });
  return { showsWork: () => input.working() && !input.transcript.lead()?.background };
}
