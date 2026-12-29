import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ActivityItem } from './composer/ui/SessionActivity';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { usePublishedChatQuoteMarks } from '@/hooks/usePublishedChatQuoteMarks';
import { useSessionAssistState } from '@/hooks/useSessionAssist';
import { legacyChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { patchSessionMetadata } from '@/sync/session-actions';
import { useI18n } from '@/lib/i18n';
import { beginReplySend, endReplySend, useReplySends } from './replySends';
import { useChatQuoteHighlightApi, type ChatQuoteMark } from './hooks/chatQuoteHighlightStore';

interface SessionReplyOptionsProps {
  sessionId: string | null;
  directory?: string;
  hidden: boolean;
  onSend: (text: string) => Promise<void>;
}

const NO_MARKS: ChatQuoteMark[] = [];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const SessionReplyOptions: React.FC<SessionReplyOptionsProps> = React.memo(({ sessionId, directory, hidden, onSend }) => {
  const { assist, replies, question } = useSessionAssistState(sessionId ?? '', directory);
  const { t } = useI18n();
  const offline = useChatActionUnavailable();
  const [dismissing, setDismissing] = React.useState(false);
  const sending = useReplySends((state) => sessionId !== null && state.sessionIds.has(sessionId));

  const messageId = question?.messageId;
  const quote = question?.quote;
  const marks = React.useMemo<ChatQuoteMark[]>(() => (messageId && quote ? [{
    id: `question:${messageId}`,
    messageId,
    anchor: legacyChatQuoteAnchor(quote),
    comment: '',
    readOnly: true,
    tone: 'question',
  }] : NO_MARKS), [messageId, quote]);
  usePublishedChatQuoteMarks(useChatQuoteHighlightApi(), marks);

  const handleSend = async (reply: string) => {
    if (!sessionId || !beginReplySend(sessionId)) return;
    try {
      await onSend(reply);
    } finally {
      endReplySend(sessionId);
    }
  };

  const handleDismiss = async () => {
    if (!sessionId || dismissing) return;
    setDismissing(true);
    try {
      await patchSessionMetadata(sessionId, undefined, (metadata) => {
        const namespace = isRecord(metadata.openchamber) ? metadata.openchamber : {};
        const currentAssist = isRecord(namespace.assist) ? namespace.assist : {};
        const nextAssist = { ...currentAssist };
        delete nextAssist.suggestion;
        delete nextAssist.replies;
        delete nextAssist.quote;
        return { ...metadata, openchamber: { ...namespace, assist: nextAssist } };
      });
    } catch (error) {
      console.warn('Failed to dismiss the suggested replies:', error);
    } finally {
      setDismissing(false);
    }
  };

  if (!assist || replies.length === 0 || hidden) return null;

  const options = (
    <>
        {replies.map((reply) => (
          <Button
            key={reply}
            type="button"
            variant="secondary"
            size="sm"
            disabled={offline || sending}
            onClick={() => { void handleSend(reply); }}
            onMouseDown={(event) => event.preventDefault()}
            className="h-auto min-h-7 max-w-full shrink items-start whitespace-normal py-1 text-start typography-meta font-normal"
          >
            <Icon name="arrow-up" className="mt-0.5 size-3.5 text-muted-foreground transition-colors group-hover:text-foreground" />
            <span dir="auto" className="min-w-0 break-words">{reply}</span>
          </Button>
        ))}
    </>
  );
  return (
    <ActivityItem kind="replies" icon="arrow-up" label={t('chat.suggestion.groupAria')} quick={options} quickKey={JSON.stringify(replies)}>
    <div className="flex items-start gap-1 border-b border-edge py-1.5 ps-2 pe-1.5" data-reply-options="">
      <div role="group" aria-label={t('chat.suggestion.groupAria')} className="flex min-w-0 flex-1 flex-wrap gap-1.5">{options}</div>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => { void handleDismiss(); }}
            onMouseDown={(event) => event.preventDefault()}
            aria-label={t('chat.suggestion.dismissAria')}
            className="size-7 shrink-0"
          >
            <Icon name="close" className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{t('chat.suggestion.dismissAria')}</TooltipContent>
      </Tooltip>
    </div>
    </ActivityItem>
  );
});

SessionReplyOptions.displayName = 'SessionReplyOptions';
