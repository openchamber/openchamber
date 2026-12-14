import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";
import { EMPTY_ROW_MESSAGE_IDS } from "@/components/chat/timeline/emptyCollections";
import type { RenderEntry } from "@/components/chat/timeline/types";

export function approvalFooterInputs(
  sessionKey: string,
  directory: string | undefined,
  baseDisplayMessages: ChatMessageEntry[],
  trailingStreamingEntry: RenderEntry | undefined,
) {
  const liveMessageIds = trailingStreamingEntry?.kind === "turn"
    ? trailingStreamingEntry.turn.assistantMessageIds
    : trailingStreamingEntry
      ? [trailingStreamingEntry.message.info.id]
      : EMPTY_ROW_MESSAGE_IDS;

  return { sessionId: sessionKey, directory, messages: baseDisplayMessages, liveMessageIds };
}
