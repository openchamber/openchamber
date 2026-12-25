import type { Accessor } from "nsh";
import type { MessageShell, SessionShell, TranscriptChange } from "openchamber-native";

import { createNoticeHold } from "../chat/held-notices";
import { dropPendingPrompt, notePendingPromptDrawn, notePendingPromptsHidden, pendingPrompts } from "../chat/pending-prompts";

export function createPendingPlacement({ session, messageOf, applyChanges }: {
  session: Accessor<SessionShell | null>;
  messageOf: (id: string) => MessageShell | undefined;
  applyChanges: (changes: TranscriptChange[]) => void;
}) {
  const unechoed = new Map<string, MessageShell>();
  const heldBack = createNoticeHold(() => session()?.id);
  const place = () => {
    const id = session()?.id;
    const waiting = pendingPrompts().filter((prompt) => prompt.sessionId === id && !heldBack(prompt.message));
    const kept = new Set(waiting.map((prompt) => prompt.message.id));
    const changes: TranscriptChange[] = [];
    for (const [messageId, shell] of unechoed) {
      if (kept.has(messageId)) continue;
      unechoed.delete(messageId);
      if (messageOf(messageId) === shell) changes.push({ kind: "removed", message: shell });
    }
    for (const { message } of waiting) {
      const placed = messageOf(message.id);
      const drawn = unechoed.get(message.id);
      if (placed && placed !== drawn) {
        dropPendingPrompt(message.id);
        continue;
      }
      if (placed && drawn === message) continue;
      unechoed.set(message.id, message);
      notePendingPromptDrawn(message.id);
      changes.push({ kind: "message", message });
    }
    if (changes.length > 0) applyChanges(changes);
  };

  const liftWaiting = (changes: readonly TranscriptChange[]) => {
    if (!changes.some(({ kind, message }) => kind === "message" && message && !messageOf(message.id))) return;
    const lifted = [...unechoed.values()].filter((shell) => shell.waiting && messageOf(shell.id) === shell);
    for (const shell of lifted) unechoed.delete(shell.id);
    if (lifted.length > 0) applyChanges(lifted.map((message) => ({ kind: "removed", message })));
  };

  const hide = () => {
    const shown = [...unechoed.keys()];
    unechoed.clear();
    notePendingPromptsHidden(shown);
  };

  return { heldBack, place, liftWaiting, hide };
}
