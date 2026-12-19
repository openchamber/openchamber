import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor, ViewRef } from "nsh";

import { isWaitingPageRevealPending, pendingWaitingPageID, releaseWaitingPageRevealOutside, subscribeRequestReveal, takeWaitingPageReveal } from "@/sync/request-reveal";

import { TranscriptForms } from "../../ui/transcript-forms";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import { createChatRequests } from "../composer/chat-requests";
import { createPanelClearance } from "../composer/panel-clearance";

type ColumnRequestsInput = {
  transcriptShown: () => boolean;
  atEnd: Accessor<boolean>;
  sessionId: () => string | null;
  directory: () => string | null;
  show: (block: ViewRef) => void;
  toEnd: () => void;
  testID?: string;
};

export function createColumnRequests(input: ColumnRequestsInput) {
  const clearance = signal<FloatingPanelClearance | null>(null);
  const publish = createPanelClearance(clearance.set);
  const requests = createChatRequests({
    sessionId: () => input.sessionId() || null,
    directory: () => input.directory() ?? "",
    transcriptShown: input.transcriptShown,
    readingHistory: () => !input.atEnd(),
    onClearanceChange: publish,
  });
  const blocks = new Map<string, ViewRef>();
  let requested: string | null = null;

  const showRequested = () => {
    const sessionId = untracked(input.sessionId);
    if (!isWaitingPageRevealPending(sessionId)) return;
    const id = pendingWaitingPageID();
    if (!takeWaitingPageReveal(sessionId)) return;
    const block = id === null ? undefined : blocks.get(id);
    if (block) input.show(block);
    else {
      requested = id;
      input.toEnd();
    }
  };
  effect(() => {
    const sessionId = input.sessionId();
    untracked(() => {
      blocks.clear();
      requested = null;
      releaseWaitingPageRevealOutside(sessionId);
      showRequested();
    });
  });
  cleanup(subscribeRequestReveal(showRequested));

  return {
    requests,
    clearance,
    onComposerClearance: (next: FloatingPanelClearance | null) => publish("composer", next),
    footer: () => (
      <If when={requests.formsInChat() ? input.sessionId() : null}>
        {(sessionId) => (
          <TranscriptForms
            sessionId={sessionId()}
            directory={input.directory() ?? undefined}
            forms={requests.forms()}
            recovered={requests.recovered()}
            card={requests.formCard}
            onWaitingBlock={(id, block) => {
              blocks.set(id, block);
              if (requested !== id && !untracked(input.atEnd)) return;
              requested = null;
              input.show(block);
            }}
            testID={input.testID}
          />
        )}
      </If>
    ),
  };
}
