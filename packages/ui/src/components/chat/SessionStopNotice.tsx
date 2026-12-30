import { getLastConversationMessage, type Message, type Session } from '@/lib/opencode/model';
import { readStopSummary } from '@/lib/opencode/session-notices';
import { hookNoticeSchema } from '@/lib/opencode/hook-notice';
import { useSessionMessagesSelector, useSessionSelector } from '@/sync/sync-context';
import { SessionNoticeBlock } from './message/SessionNoticeBlock';

const stopSummary = (session?: Session) => session?.revert?.messageID ? undefined : session?.metadata?.openchamberHookStop;
const answerTime = (messages: Message[]) => {
  const last = getLastConversationMessage(messages);
  return last?.role === 'assistant' ? last.time.completed : undefined;
};

export function SessionStopNotice({ sessionId, directory }: { sessionId: string; directory?: string }) {
  const summary = useSessionSelector(sessionId, directory, stopSummary);
  const answeredAt = useSessionMessagesSelector(summary ? sessionId : '', directory, answerTime);
  const result = readStopSummary(summary, sessionId, answeredAt);
  if (!result) return null;
  const parsed = hookNoticeSchema.safeParse({
    kind: 'hook', event: 'Stop', status: result.status === 'ok' ? 'ok' : 'error',
    warning: result.status === 'warning' ? true : undefined,
    unsupported: result.unsupported, outcomes: result.outcomes, count: result.count,
  });
  if (!parsed.success) return null;
  return (
    <div className="chat-message-column" data-stop-notice="">
      <SessionNoticeBlock notice={parsed.data} blockId={`stop:${sessionId}:${answeredAt}`} />
    </div>
  );
}
