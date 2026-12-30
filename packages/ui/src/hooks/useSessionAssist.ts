import { useSession, useSessionStatus } from '@/sync/sync-context';
import { getCurrentSessionAssist, type SessionAssistPayload } from '@/lib/sessionAssistMetadata';
import { useUIStore } from '@/stores/useUIStore';

const NO_REPLIES: readonly string[] = [];

export interface SessionAssistState {
  assist: SessionAssistPayload | null;
  replies: readonly string[];
  question: { messageId: string; quote: string } | null;
  sessionKnown: boolean;
}

export function useSessionAssistState(sessionId: string, directory?: string): SessionAssistState {
  const session = useSession(sessionId, directory);
  const status = useSessionStatus(sessionId, directory);
  const sessionSuggestionEnabled = useUIStore((state) => state.sessionSuggestionEnabled);

  const isIdle = !status || status.type === 'idle';
  const assist = isIdle ? getCurrentSessionAssist(session) : null;
  const replies = sessionSuggestionEnabled && assist ? assist.replies : NO_REPLIES;

  return {
    assist,
    replies,
    question: replies.length > 0 && assist?.quote ? { messageId: assist.forMessageID, quote: assist.quote } : null,
    sessionKnown: session !== undefined && session !== null,
  };
}
