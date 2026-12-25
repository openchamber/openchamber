import type { TranscriptStore } from "../../stores/transcript";

export function writingModelOf(transcript: Pick<TranscriptStore, "rows" | "lastConversationMessage">) {
  void transcript.rows();
  const last = transcript.lastConversationMessage();
  return last?.providerId && last.modelId ? { providerId: last.providerId, modelId: last.modelId } : null;
}
