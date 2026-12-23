import type { Message, Part } from "@/lib/opencode/model";
import { readPromptOrigin } from "@/lib/opencode/prompt-origin";
import type { TranscriptPrompt } from "@/sync/user-message-history";

export function transcriptHistoryOf(
  items: readonly { info: Message; parts: Part[] }[],
  revertMessageId?: string,
) {
  // The API returns descending pages; React's history builder reads transcript order.
  const ordered = [...items].reverse();
  const history: TranscriptPrompt[] = [];
  const commands: TranscriptPrompt[] = [];
  for (const { info, parts } of ordered) {
    if (info.id === revertMessageId) break;
    if (info.role === "shell") {
      if (info.command) commands.push({ text: info.command, createdAt: info.time.created });
    } else if (info.role === "user" && !readPromptOrigin(info)) {
      const first = parts.find((part) => part.type === "text" && part.text.length > 0);
      if (first?.type === "text") history.push({ text: first.text, createdAt: info.time.created });
    }
  }
  return { history, commands };
}

const isRecalled = ({ role }: { role: string }) => role === "user" || role === "shell";

export function holdsTranscriptPrompts(
  items: readonly { info: { id: string; role: string } }[],
  transcript: readonly { id: string; role: string }[],
): boolean {
  const oldest = items.findIndex(({ info }) => info.id === transcript[0]?.id);
  if (oldest < 0) return false;
  const read = items.slice(0, oldest + 1).map(({ info }) => info).filter(isRecalled).reverse();
  const shown = transcript.filter(isRecalled);
  return read.length === shown.length && read.every(({ id }, at) => id === shown[at].id);
}
