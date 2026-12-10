import { effect, signal, untracked } from "nsh";
import type { TranscriptStore } from "../../stores/transcript";
import type { SessionListStore } from "../../stores/sessions";

export type OpenSession = (id: string, messageId?: string | null) => void;

export function mentionNavigation(sessions: SessionListStore, transcript: TranscriptStore): OpenSession {
  const target = signal<{ id: string; messageId: string } | null>(null);
  effect(() => {
    const request = target();
    if (!request || transcript.session()?.id !== request.id) return;
    // Opening a session and receiving its page are separate notifications.
    transcript.rows();
    if (untracked(() => transcript.revealMessage(request.messageId))) target.set(null);
  });
  return (id, messageId) => {
    target.set(messageId ? { id, messageId } : null);
    sessions.select(id);
  };
}
