import React from 'react';
import { toast } from '@/components/ui/toast';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/sync/sync-context';
import { readMessageFocusInFlight, requestMessageFocus, subscribeMessageFocusStatus } from '@/lib/router/messageFocus';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { getContextObligatoryMessages } from '@/lib/contextObligatoryMessages';
import { setContextObligatoryMessage } from '@/sync/session-actions';
import { WorkStatusRow, WorkStatusRowFold, WorkStatusSection } from './WorkStatusPrimitives';
import { usePinnedMessageLabels } from '@/hooks/usePinnedMessageLabels';
import { useLeaveWorkStatus } from './leaveWorkStatus';
import { useReportWorkStatusPresence } from './presenceContext';

type Props = {
  sessionId: string | null;
  directory: string | null;
};

const PINNED_LIMIT = 3;

export const WorkStatusPinnedSection: React.FC<Props> = ({ sessionId, directory }) => {
  const { t } = useI18n();
  const directorySession = useSession(sessionId ?? '', directory ?? undefined);
  const globalSession = useGlobalSessionsStore(React.useCallback(
    (state) => sessionId ? state.entityById.get(sessionId) : undefined,
    [sessionId],
  ));
  const session = directorySession ?? globalSession;
  const entries = React.useMemo(() => getContextObligatoryMessages(session), [session]);
  const ids = React.useMemo(() => entries.map((entry) => entry.id), [entries]);
  const pinned = usePinnedMessageLabels(sessionId, directory, ids, 'all', 1);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const handleUnpin = React.useCallback(async (messageId: string) => {
    if (!sessionId || busyId) return;
    setBusyId(messageId);
    try {
      await setContextObligatoryMessage(
        sessionId,
        directory,
        { id: messageId, createdAt: 0, role: 'user' },
        false,
      );
    } catch {
      toast.error(t('chat.workStatus.pinned.unpinFailed'));
    } finally {
      setBusyId((current) => (current === messageId ? null : current));
    }
  }, [busyId, directory, sessionId, t]);

  const leaveWorkStatus = useLeaveWorkStatus();
  const handleReveal = React.useCallback((messageId: string) => {
    if (!sessionId) return;
    requestMessageFocus(sessionId, messageId);
    leaveWorkStatus?.();
  }, [leaveWorkStatus, sessionId]);

  const inFlightId = React.useSyncExternalStore(
    subscribeMessageFocusStatus,
    () => readMessageFocusInFlight(sessionId),
    () => null,
  );

  useReportWorkStatusPresence('pinned', pinned.length > 0);

  if (pinned.length === 0) return null;

  return (
    <WorkStatusSection title={t('chat.workStatus.section.pinned')}>
      <WorkStatusRowFold resetKey={sessionId} limit={PINNED_LIMIT} rows={pinned.map((entry) => (
        <WorkStatusRow
          key={entry.id}
          leading={(
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="pointer-events-auto inline-flex shrink-0">
                  <button
                    type="button"
                    disabled={busyId === entry.id}
                    aria-label={t('chat.workStatus.pinned.unpin')}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleUnpin(entry.id);
                    }}
                    className="-m-0.5 shrink-0 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
                  >
                    {inFlightId === entry.id
                      ? <Icon name="loader-4" className="size-[0.8125rem] animate-spin text-muted-foreground" aria-hidden />
                      : <Icon name="pushpin-2-fill" className="size-[0.8125rem]" style={{ color: 'var(--primary)' }} />}
                  </button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>{t('chat.workStatus.pinned.unpin')}</TooltipContent>
            </Tooltip>
          )}
          muted
          label={entry.text ?? t('chat.workStatus.pinned.unavailable')}
          labelDir={entry.text ? 'auto' : undefined}
          onClick={() => handleReveal(entry.id)}
          ariaLabel={t('chat.workStatus.pinned.reveal')}
        />
      ))} />
    </WorkStatusSection>
  );
};
