import { effect, signal, untracked } from "nsh";
import { Transcript, type MessageShell } from "openchamber-native";

import { transcript } from "../../sources/desktop-data";
import type { SessionRecordChoice } from "./composer-choices";

type ReplyChoice = SessionRecordChoice & { id: string };

/** React's findLatestUserModelChoice: the newest answer that has parts, with its agent, model and effort. */
function latestReply(messages: readonly MessageShell[]): ReplyChoice | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== "assistant" || message.parts.length === 0) continue;
    const provider = message.providerId?.trim();
    const model = message.modelId?.trim();
    return {
      id: message.id,
      agent: message.agent?.trim() || null,
      model: provider && model ? `${provider}/${model}` : null,
      variant: message.variant?.trim() || null,
    };
  }
  return null;
}

/**
 * The open session's latest answer as a model choice, for the composer of `sessionId`. It follows
 * the transcript's structural changes (text deltas are not among them) and rereads the history
 * only when a message other than the chosen one changes.
 */
export function createLatestReplyChoice(sessionId: () => string | null) {
  const choice = signal<ReplyChoice | null>(null);
  effect(() => {
    const id = sessionId();
    const open = transcript();
    if (!id || open.session !== id || !open.loaded) {
      untracked(() => choice.set(null));
      return;
    }
    const read = () => choice.set(latestReply(Transcript.messages()));
    untracked(read);
    return Transcript.subscribe((changes) => {
      const chosen = untracked(choice)?.id;
      const stale = changes.some((change) => change.kind !== "busy"
        && !(change.kind === "part" && change.part?.messageId === chosen)
        && !(change.kind === "message" && change.message?.id === chosen && change.message?.role === "assistant"));
      if (stale) read();
    });
  });
  return choice;
}
