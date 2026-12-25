import { effect, signal, untracked } from "nsh";
import { Transcript, type MessageShell } from "openchamber-native";

import { transcript } from "../../sources/desktop-data";
import { openedTranscript } from "../../sources/live-source";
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
 * only when a message other than the chosen one changes. The messages belong to the
 * session the chat opened last, which lags the native one on a switch, and this effect lags too: an
 * answer counts only for the session it was read from.
 */
export function createLatestReplyChoice(sessionId: () => string | null) {
  const choice = signal<{ session: string; reply: ReplyChoice | null } | null>(null);
  effect(() => {
    const id = sessionId();
    const open = transcript();
    if (!id || open.session !== id || !open.loaded || openedTranscript()?.session !== id) {
      untracked(() => choice.set(null));
      return;
    }
    const read = () => choice.set({ session: id, reply: latestReply(Transcript.messages()) });
    untracked(read);
    return Transcript.subscribe((changes) => {
      const chosen = untracked(choice)?.reply?.id;
      const stale = changes.some((change) => change.kind !== "busy"
        && !(change.kind === "part" && change.part?.messageId === chosen)
        && !(change.kind === "message" && change.message?.id === chosen && change.message?.role === "assistant"));
      if (stale) read();
    });
  });
  return (): ReplyChoice | null => {
    const current = choice();
    return current && current.session === sessionId() ? current.reply : null;
  };
}
