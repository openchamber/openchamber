import type { CSSProperties, ReactNode } from 'react';
import { useDurationTickerNow } from '@/hooks/useDurationTicker';
import type { SquadRow } from '@/hooks/usePoolDetails';
import { getIntlLocale, useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { formatTelemetryDuration } from '../work-status/telemetry';
import { SquadDependencies } from './SquadDependencies';
import { squadTaskTitle } from './squadLabels';
import { squadTiming } from './squadTiming';

type Props = { tasks: SquadRow[]; select: (key: string) => void };

function TimeScale({ start, end, live, children }: {
  start: number; end: number; live: boolean; children: ReactNode;
}) {
  const now = useDurationTickerNow(live);
  const span = Math.max(1, (live ? Math.max(now, end) : end) - start);
  const style: CSSProperties & { '--squad-span': number } = { '--squad-span': span };
  return <div style={style}>{children}</div>;
}

function Timeline({ tasks, select }: Props) {
  const { locale, t } = useI18n();
  const preference = useUIStore(state => state.timeFormatPreference);
  const { start, end, rows, live } = squadTiming(tasks);
  if (start > end) return <p className="text-muted-foreground">{t('lead.squad.noTiming')}</p>;
  const showDate = new Date(start).toDateString() !== new Date(live ? Date.now() : end).toDateString();
  const clock = new Intl.DateTimeFormat(getIntlLocale(locale), {
    hour: 'numeric', minute: '2-digit', second: '2-digit',
    hour12: preference === 'auto' ? undefined : preference === '12h',
    month: showDate ? 'short' : undefined, day: showDate ? 'numeric' : undefined,
  });
  const position = (at: number) => `calc(100% * ${at - start} / var(--squad-span))`;
  const muted = 'typography-micro font-normal tabular-nums text-muted-foreground';
  return <TimeScale start={start} end={end} live={live}>
    <div dir="ltr" className={`flex justify-between gap-2 px-2 pb-1 ${muted}`}>
      <bdi>{clock.format(start)}</bdi>
      <bdi>{live ? t('lead.squad.now') : clock.format(end)}</bdi>
    </div>
    {rows.map(({ task, times }) => <button type="button" key={task.key} data-squad-time={task.key} onClick={() => select(task.key)}
      className="block min-h-11 w-full space-y-1.5 rounded-md px-2 py-2 text-start hover:bg-interactive-hover focus-visible:bg-interactive-hover">
      <bdi className="oc-ui-start-align block font-medium">{squadTaskTitle(task, tasks, t)}</bdi>
      {times.some(time => time.start !== undefined || time.end !== undefined) ? times.map((time, index) => {
        const point = time.start ?? time.end;
        const partial = time.start === undefined || (time.end === undefined && !time.live);
        const numbered = time.attempt !== undefined && (times.length > 1 || time.attempt > 1);
        return <span key={index} data-squad-attempt={time.attempt} className="block space-y-1">
          {point !== undefined ? <span aria-hidden dir="ltr" className="oc-tile-inset relative block h-1.5 overflow-hidden rounded-full">
            <span data-squad-mark={partial ? 'point' : 'span'} className="absolute inset-y-0 min-w-1 rounded-full bg-status-info"
              style={{
                insetInlineStart: `min(calc(100% - ${partial ? '0.375rem' : '0.25rem'}), ${position(point)})`,
                insetInlineEnd: time.end === undefined || partial ? undefined : `calc(100% - ${position(time.end)})`,
                width: partial ? '0.375rem' : time.live ? `calc(100% - ${position(point)})` : undefined,
              }} />
          </span> : null}
          <span className={`flex flex-wrap items-center justify-between gap-x-2 ${muted}`}>
            {numbered ? <span>{t('lead.squad.attempt', { number: time.attempt })}</span> : null}
            {point === undefined ? <span>{t('lead.squad.noTiming')}</span>
              : partial ? <span>{t(time.start === undefined ? 'markdownRenderer.code.run.finished' : 'gitView.pr.checks.startedLabel')} · <bdi>{clock.format(point)}</bdi></span>
              : <span dir="ltr"><bdi>{clock.format(point)}</bdi> – <bdi>{time.end === undefined ? t('lead.squad.now') : clock.format(time.end)}</bdi></span>}
            {time.start !== undefined && time.end !== undefined ? <bdi>{formatTelemetryDuration(time.end - time.start)}</bdi> : null}
          </span>
        </span>;
      }) : <span className={muted}>{task.state === 'queued' ? t('chat.workflow.agent.queued') : t('lead.squad.noTiming')}</span>}
    </button>)}
  </TimeScale>;
}

export function SquadChart({ tasks, view, select, status }: Props & { view: 'graph' | 'time'; status: (state: string) => string }) {
  return view === 'graph' ? <SquadDependencies tasks={tasks} select={select} status={status} /> : <Timeline tasks={tasks} select={select} />;
}
