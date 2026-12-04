import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { SessionActivityDuration } from '@/components/session/SessionActivityDuration';
import { SessionActivityIndicator } from '@/components/session/SessionActivityIndicator';
import { PendingRequestBadges } from '@/components/session/sidebar/sessions/sessionRowMarks';
import { useI18n } from '@/lib/i18n';
import type { LeadStrand } from '@/lib/sessionLead';
import { cn } from '@/lib/utils';
import { useSessionTurnActivity } from '@/sync/global-session-status';
import type { LeadChild, StrandState } from './leadStrands';

const MINUTE_MS = 60_000;

const WorkingMark: React.FC<{ sessionId: string }> = ({ sessionId }) => (
  <SessionActivityIndicator state={useSessionTurnActivity(sessionId) ?? 'running'} />
);

const StrandMark: React.FC<{ sessionId: string; state: StrandState }> = ({ sessionId, state }) => {
  switch (state.kind) {
    case 'asksYou':
      return <PendingRequestBadges hasPermission={state.permission} hasForm={state.form} />;
    case 'working':
      return <WorkingMark sessionId={sessionId} />;
    case 'waiting':
      return <Icon name="timer" className="h-3 w-3 text-muted-foreground" />;
    case 'needsLead':
      return <Icon name="lead" className="h-3 w-3 text-muted-foreground" />;
    case 'failed':
      return <Icon name="error-warning" className="h-3 w-3 text-status-error" />;
    case 'done':
      return <Icon name="checkbox-circle" className="h-3 w-3 text-status-success" />;
  }
};

const StrandStateText: React.FC<{ sessionId: string; state: StrandState; now: number }> = ({ sessionId, state, now }) => {
  const { t } = useI18n();
  switch (state.kind) {
    case 'asksYou':
      return <span>{t('chat.leadDigest.strand.asksYou')}</span>;
    case 'working':
      return (
        <span className="flex items-center gap-1.5">
          {t('chat.leadDigest.strand.working')}
          <SessionActivityDuration sessionId={sessionId} running className="typography-micro" />
        </span>
      );
    case 'waiting': {
      const elapsed = Math.floor(Math.max(0, now - state.at) / MINUTE_MS);
      const waiting = state.waitingFor ? t('chat.leadDigest.strand.waitingFor', { what: state.waitingFor }) : t('chat.leadDigest.strand.waiting');
      const time = state.minutes === undefined
        ? t('chat.leadDigest.strand.elapsed', { elapsed })
        : t('chat.leadDigest.strand.elapsedOf', { elapsed, minutes: Math.round(state.minutes) });
      return <span dir="auto" className="truncate">{`${waiting} · ${time}`}</span>;
    }
    case 'needsLead':
      return <span>{t('chat.leadDigest.strand.needsLead')}</span>;
    case 'failed':
      return <span className="text-status-error">{t('chat.leadDigest.strand.failed')}</span>;
    case 'done':
      return <span>{t('chat.leadDigest.strand.done')}</span>;
  }
};

const plain = (text: string) => text.replace(/`/g, '');

export const LeadStrandRow: React.FC<{
  strand: LeadStrand;
  child: LeadChild | undefined;
  now: number;
  onOpen: (child: LeadChild) => void;
}> = ({ strand, child, now, onOpen }) => {
  const title = plain(strand.title);
  const line = plain(strand.line);
  const state = child?.state ?? null;
  const content = (
    <>
      <span className="flex h-5 w-3 shrink-0 items-center justify-center">
        {child && state ? <StrandMark sessionId={child.session.id} state={state} /> : null}
      </span>
      <span dir="auto" className="min-w-0 flex-1 truncate oc-ui-start-align" title={[title, line].filter(Boolean).join('\n')}>
        {title ? <span className="text-foreground">{title}</span> : null}
        {title && line ? ' ' : null}
        {line ? <span className={title ? 'text-muted-foreground' : 'text-foreground'}>{line}</span> : null}
      </span>
      {child && state ? (
        <span className="flex max-w-[45%] shrink-0 items-center text-muted-foreground tabular-nums">
          <StrandStateText sessionId={child.session.id} state={state} now={now} />
        </span>
      ) : null}
    </>
  );
  const rowClass = 'flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-0.5 text-start typography-meta';
  return (
    <li data-lead-strand="" data-lead-strand-state={state?.kind}>
      {child ? (
        <button type="button" className={cn(rowClass, 'hover:bg-interactive-hover focus-visible:bg-interactive-hover focus-visible:outline-none')} onClick={() => onOpen(child)}>
          {content}
        </button>
      ) : <div className={rowClass}>{content}</div>}
    </li>
  );
};
