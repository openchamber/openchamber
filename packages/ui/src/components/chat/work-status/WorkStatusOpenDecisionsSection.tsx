import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { readMessageFocusInFlight, requestMessageFocus, subscribeMessageFocusStatus } from '@/lib/router/messageFocus';
import { WorkStatusRow, WorkStatusRowAction, WorkStatusSection } from './WorkStatusPrimitives';
import { useLeaveWorkStatus } from './leaveWorkStatus';
import { useReportWorkStatusPresence } from './presenceContext';
import type { DecisionRow } from './openDecisions/model';
import { useOpenDecisions } from '@/hooks/useOpenDecisions';

type Props = {
  sessionId: string | null;
  directory: string | null;
  visible: boolean;
};

export const WorkStatusOpenDecisionsSection: React.FC<Props> = ({ sessionId, directory, visible }) => {
  const { t } = useI18n();
  const { list, more, retry, retryPages } = useOpenDecisions(sessionId, directory, visible);
  const leaveWorkStatus = useLeaveWorkStatus();
  const reveal = React.useCallback((messageId: string) => {
    if (!sessionId) return;
    requestMessageFocus(sessionId, messageId);
    leaveWorkStatus?.();
  }, [leaveWorkStatus, sessionId]);
  const inFlightId = React.useSyncExternalStore(
    subscribeMessageFocusStatus,
    () => readMessageFocusInFlight(sessionId),
    () => null,
  );
  useReportWorkStatusPresence('openDecisions', sessionId !== null);
  if (!sessionId) return null;

  const labelOf = (row: DecisionRow): string => {
    if (row.kind === 'block') return row.title ?? t('chat.workStatus.openDecisions.untitledBlock');
    if (row.title) return row.title;
    return row.state === 'locating' ? t('chat.workStatus.openDecisions.locating') : t('chat.workStatus.openDecisions.untitledPage');
  };
  const noteOf = (row: DecisionRow): string | null => {
    if (row.kind !== 'page') return null;
    if (row.state === 'hidden') return t('chat.workStatus.openDecisions.hiddenByRevert');
    return row.state === 'not-found' ? t('chat.workStatus.openDecisions.notFound') : null;
  };

  const jumpOf = (row: DecisionRow): (() => void) | undefined => {
    const { messageId } = row;
    return messageId !== null && (row.kind === 'block' || row.state === 'found') ? () => reveal(messageId) : undefined;
  };

  const retryName = (failure: 'chat.workStatus.openDecisions.error' | 'chat.workStatus.openDecisions.pagesFailed'): string => (
    `${t('chat.workStatus.openDecisions.retry')}: ${t(failure)}`
  );
  const status: React.ReactNode[] = [];
  const note = (key: string, text: string, action?: React.ReactNode) => status.push(
    <WorkStatusRow key={key} muted label={text} value={action} />,
  );
  if (list.scan === 'scanning') {
    status.push(
      <WorkStatusRow
        key="scanning"
        muted
        label={t(list.rechecking ? 'chat.workStatus.openDecisions.rechecking' : 'chat.workStatus.openDecisions.scanning')}
        value={<Icon name="loader-4" className="size-[0.8125rem] animate-spin text-muted-foreground" aria-hidden />}
      />,
    );
  }
  if (list.failed) {
    note('error', t('chat.workStatus.openDecisions.error'), (
      <WorkStatusRowAction onClick={retry} ariaLabel={retryName('chat.workStatus.openDecisions.error')}>
        {t('chat.workStatus.openDecisions.retry')}
      </WorkStatusRowAction>
    ));
  }
  if (list.scan === 'incomplete') {
    note('incomplete', t('chat.workStatus.openDecisions.incomplete'), (
      <WorkStatusRowAction onClick={more}>{t('chat.workStatus.openDecisions.checkOlder')}</WorkStatusRowAction>
    ));
  }
  if (list.checking) note('checking', t('chat.workStatus.openDecisions.checking'));
  if (list.unknown) note('unknown', t('chat.workStatus.openDecisions.unknown'));
  if (list.pages === 'loading') note('pages-loading', t('chat.workStatus.openDecisions.pagesLoading'));
  if (list.pages === 'failed') {
    note('pages-failed', t('chat.workStatus.openDecisions.pagesFailed'), (
      <WorkStatusRowAction onClick={retryPages} ariaLabel={retryName('chat.workStatus.openDecisions.pagesFailed')}>
        {t('chat.workStatus.openDecisions.retry')}
      </WorkStatusRowAction>
    ));
  }
  if (list.pages === 'unavailable') note('pages-unavailable', t('chat.workStatus.openDecisions.pagesUnavailable'));
  if (list.none) note('none', t('chat.workStatus.openDecisions.none'));

  return (
    <WorkStatusSection title={t('chat.workStatus.section.openDecisions')} icon="question">
      {list.rows.map((row) => (
        <div key={row.id} data-open-decision-row="">
          <WorkStatusRow
            label={labelOf(row)}
            labelDir="auto"
            detail={noteOf(row) ?? undefined}
            value={row.messageId !== null && inFlightId === row.messageId
              ? <Icon name="loader-4" className="size-[0.8125rem] animate-spin text-muted-foreground" aria-hidden />
              : undefined}
            onClick={jumpOf(row)}
          />
        </div>
      ))}
      {status}
    </WorkStatusSection>
  );
};
