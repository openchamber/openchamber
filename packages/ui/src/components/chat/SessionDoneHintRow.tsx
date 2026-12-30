import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ActivityItem } from './composer/ui/SessionActivity';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { leaveFinishedSessions } from '@/lib/sessionTabs';
import { isDoneSuggested } from '@/lib/sessionWorkMetadata';
import { setSessionWorkState } from '@/sync/session-actions';
import { settleRunningOperatorChildren } from '@/sync/operator-children-done';
import { useSession, useSessionStatus } from '@/sync/sync-context';
import { useUIStore } from '@/stores/useUIStore';

interface SessionDoneHintRowProps {
  sessionId: string | null;
  directory?: string;
}

export const SessionDoneHintRow: React.FC<SessionDoneHintRowProps> = React.memo(({ sessionId, directory }) => {
  const { t } = useI18n();
  const session = useSession(sessionId ?? '', directory);
  const status = useSessionStatus(sessionId ?? '', directory);
  const sessionWorkEnabled = useUIStore((state) => state.sessionWorkEnabled);
  const sessionDoneHintEnabled = useUIStore((state) => state.sessionDoneHintEnabled);
  const [pending, setPending] = React.useState(false);
  const isIdle = !status || status.type === 'idle';

  if (!sessionId || !session || !sessionWorkEnabled || !sessionDoneHintEnabled || !isIdle || session.time?.archived || !isDoneSuggested(session)) return null;

  const handleMarkDone = async () => {
    if (pending) return;
    setPending(true);
    try {
      if (!await settleRunningOperatorChildren([sessionId])) return;
      await setSessionWorkState(sessionId, directory, 'done');
      leaveFinishedSessions([sessionId]);
    } catch {
      toast.error(t('sessions.sidebar.session.work.updateFailed'));
    } finally {
      setPending(false);
    }
  };

  const action = (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              aria-busy={pending}
              onClick={() => { void handleMarkDone(); }}
              onMouseDown={(event) => event.preventDefault()}
              className="typography-meta shrink-0 text-status-success hover:text-status-success"
            >
              <ButtonFeedback state={pending ? 'pending' : null}>{t('chat.work.doneHint.action')}</ButtonFeedback>
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.markDone')}</TooltipContent>
      </Tooltip>
  );
  return (
    <ActivityItem kind="done" icon="check" label={t('chat.activity.done')} title={t('chat.work.doneHint.text')} color="var(--status-success)" quick={action}>
      <div className="flex oc-composer-row items-center gap-2 border-b border-edge ps-3 pe-1.5">
        <Icon name="check" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate typography-meta text-muted-foreground">{t('chat.work.doneHint.text')}</span>
        {action}
      </div>
    </ActivityItem>
  );
});

SessionDoneHintRow.displayName = 'SessionDoneHintRow';
