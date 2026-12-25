import React from 'react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { useOnDurationTick } from '@/hooks/useDurationTicker';
import { useSessionActivityStartedAt } from '@/sync/session-activity-timing';
import { useSessionFinishedTurnDurationMs } from '@/sync/session-turn-duration';
import { formatSessionActivityDuration } from './sessionActivityDurationFormat';

const RunningDuration: React.FC<{ startedAt: number; className?: string }> = ({ startedAt, className }) => {
  const { t } = useI18n();
  const ref = React.useRef<HTMLSpanElement>(null);
  const [mountedAt] = React.useState(() => Date.now());
  const read = React.useCallback((now: number) => {
    const label = formatSessionActivityDuration(Math.max(0, now - startedAt), t);
    return { label, description: t('sessions.sidebar.session.status.activeFor', { duration: label }) };
  }, [startedAt, t]);
  useOnDurationTick(true, React.useCallback((now: number) => {
    const element = ref.current;
    const text = element?.firstChild;
    if (!element || !text) return;
    const { label, description } = read(now);
    if (text.nodeValue === label) return;
    text.nodeValue = label;
    element.title = description;
    element.setAttribute('aria-label', description);
  }, [read]));

  const { label, description } = read(mountedAt);
  return (
    <span
      ref={ref}
      className={cn('shrink-0 tabular-nums text-[var(--status-info)]', className)}
      aria-label={description}
      title={description}
    >
      {label}
    </span>
  );
};

export const SessionActivityDuration: React.FC<{
  sessionId: string;
  running: boolean;
  className?: string;
}> = ({ sessionId, running, className }) => {
  const { t } = useI18n();
  const startedAt = useSessionActivityStartedAt(sessionId);
  const settledMs = useSessionFinishedTurnDurationMs(sessionId);

  if (running) return startedAt === undefined ? null : <RunningDuration startedAt={startedAt} className={className} />;
  if (settledMs === undefined) return null;

  const label = formatSessionActivityDuration(settledMs, t);
  const description = t('sessions.sidebar.session.status.lastTurnDuration', { duration: label });
  return (
    <span
      className={cn('shrink-0 tabular-nums text-[var(--status-success)]', className)}
      aria-label={description}
      title={description}
    >
      {label}
    </span>
  );
};
