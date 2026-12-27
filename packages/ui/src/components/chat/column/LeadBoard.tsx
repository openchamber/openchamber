import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { useLatestRef } from '@/hooks/useLatestRef';
import type { NeedsYou } from '@/hooks/useNeedsYou';
import type { BoardRow, BoardSection, LeadBoard as Board, LeadBoardState } from '@/hooks/useLeadBoard';
import { useLeadVisible } from '@/hooks/useLeadOverview';
import { usePageValue } from '@/hooks/useLeadPages';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { openWorkflowRunInPanel } from '@/lib/workflows/panel';
import { boardAge, boardAgo, boardCause, boardCount, boardMoney, boardUnread } from './boardText';
import { openLeadSession } from './openLeadSession';
import { isFinished, squadTitle, type Squad } from './squadLabels';
import { useLeadDate } from './useLeadDate';

const SQUADS_SHOWN = 8;
const FINISHED_SQUADS_SHOWN = 5;

type OpenTask = (task: NonNullable<BoardRow['task']>) => void;
type Place = { sessionId: string; directory: string; openTask: OpenTask; onNavigate?: () => void };

function openerOf({ kind, id, task, sessionId, nodeId }: BoardRow, place: Place) {
  if (task) return () => place.openTask(task);
  if (kind === 'run') {
    if (isVSCodeRuntime()) return undefined;
    return () => {
      place.onNavigate?.();
      void openWorkflowRunInPanel(place.directory, place.sessionId, id);
    };
  }
  return sessionId ? () => void openLeadSession(sessionId, nodeId, place.onNavigate) : undefined;
}

export function Line({ icon, color, title, quiet, time, note, warning, open, ...rest }: {
  icon: IconName; color: string; title: string; quiet?: boolean; time?: string; note?: React.ReactNode; warning?: string; open?: () => void;
  'data-board-row'?: string; 'data-lead-pool'?: string; 'data-pool-task'?: string;
}) {
  const layout = 'flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-1.5 text-start pointer-coarse:min-h-11';
  const content = <>
    <Icon name={icon} aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', color)} />
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline gap-2">
        <bdi className={cn('oc-ui-start-align line-clamp-2 min-w-0 flex-1', quiet ? 'text-foreground/80' : 'font-medium text-foreground')}>{title}</bdi>
        {time ? <span className="shrink-0 typography-micro tabular-nums text-muted-foreground">{time}</span> : null}
      </span>
      {note || warning ? <span dir="auto" className="oc-ui-start-align line-clamp-2 text-muted-foreground">
        {note}{note && warning ? ' · ' : ''}{warning ? <span className="text-status-warning">{warning}</span> : null}
      </span> : null}
    </span>
    {open ? <Icon name="arrow-right-s" aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : null}
  </>;
  return <li {...rest}>
    {open ? <button type="button" onClick={open} className={cn(layout, 'transition-colors hover:bg-interactive-hover focus-visible:bg-interactive-hover')}>{content}</button>
      : <div className={layout}>{content}</div>}
  </li>;
}

type Look = Pick<React.ComponentProps<typeof Line>, 'icon' | 'color'>;

const lookOf = (section: BoardSection, state: string): Look => {
  if (section === 'stuck') return { icon: 'error-warning', color: 'text-status-warning' };
  if (section === 'finished') return state === 'dropped' ? { icon: 'close-circle', color: 'text-muted-foreground' } : { icon: 'checkbox-circle', color: 'text-status-success' };
  return state === 'working' ? { icon: 'record-circle', color: 'text-status-info' } : { icon: 'checkbox-blank-circle', color: 'text-muted-foreground' };
};

const Row = React.memo(function Row({ row, section, squad, now, place }: { row: BoardRow; section: BoardSection; squad?: string; now: number; place: Place }) {
  const { t, locale } = useI18n();
  const finished = section === 'finished';
  const dropped = row.state === 'dropped';
  const cause = boardCause(row, now, locale, t) || (dropped ? t('chat.statusRow.todo.status.cancelled') : finished ? '' : t('chat.leadDigest.track.working'));
  const note = finished && !dropped ? '' : cause;
  return <Line {...lookOf(section, row.state)} data-board-row={row.id} title={row.title} quiet={finished} open={openerOf(row, place)}
    note={squad ? <>{note}{note ? ' · ' : ''}<bdi>{squad}</bdi></> : note}
    time={row.since === null ? undefined : finished ? boardAgo(t, row.since, now) : boardAge(now - row.since, locale)} />;
});

const heading = 'flex min-h-8 w-full items-center gap-1.5 px-2 text-start typography-meta font-medium text-[var(--oc-text-intermediate)]';

function Count({ value }: { value: number }) {
  const { locale } = useI18n();
  return <bdi className="oc-tile-inset rounded-full px-1.5 py-0.5 typography-micro tabular-nums text-muted-foreground">{value.toLocaleString(locale)}</bdi>;
}

function More({ name, more, less }: { name: string; more?: () => void; less?: () => void }) {
  const { t } = useI18n();
  if (!more && !less) return null;
  return <div className="flex gap-1 ps-6">
    {more ? <Button variant="ghost" size="sm" className="pointer-coarse:min-h-9" data-board-more={name} onClick={more}>{t('inlineComment.actions.showMore')}</Button> : null}
    {less ? <Button variant="ghost" size="sm" className="pointer-coarse:min-h-9" onClick={less}>{t('inlineComment.actions.showLess')}</Button> : null}
  </div>;
}

type SquadNames = ReadonlyMap<string, string>;

function Rows({ name, board, state, names, now, place }: { name: BoardSection; board: Board; state: LeadBoardState; names: SquadNames; now: number; place: Place }) {
  const { more, items } = board.sections[name];
  return <>
    <ul>{items.map((row) => <Row key={row.id} row={row} section={name} squad={row.task ? names.get(row.task.poolId) : undefined} now={now} place={place} />)}</ul>
    <More name={name} more={more ? () => state.more(name) : undefined} less={state.expanded(name) ? () => state.less(name) : undefined} />
  </>;
}

function Squads({ name, squads, names, stuckTasks, first, now, open }: {
  name: string; squads: Squad[]; names: SquadNames; stuckTasks: Board['stuckTasks']; first: number; now: number; open: (poolId: string) => void;
}) {
  const { t, locale } = useI18n();
  const [limit, setLimit] = usePageValue(`${name}:limit`, first);
  return <>
    <ul>{squads.slice(0, limit).map((pool) => {
      const { poolId, done, total, running, state, closedAt } = pool;
      const finished = isFinished(pool);
      const stuck = finished ? 0 : stuckTasks[poolId] ?? 0;
      const activity = finished ? state === 'stopped' ? t('multirun.overview.status.stopped') : ''
        : state === 'paused' ? t('chat.goal.status.paused') : running ? t('chat.leadDigest.summary.working', { count: running }) : '';
      return <Line key={poolId} data-lead-pool={poolId} icon="group" color={finished ? 'text-muted-foreground' : 'text-status-info'} title={names.get(poolId) ?? poolId} quiet={finished}
        note={[t('lead.squad.progress', { done, total }), activity].filter(Boolean).join(' · ')}
        warning={stuck ? t('lead.board.stuckCount', { count: stuck.toLocaleString(locale) }) : undefined}
        time={closedAt === undefined ? undefined : boardAgo(t, closedAt, now)} open={() => open(poolId)} />;
    })}</ul>
    <More name={name} more={squads.length > limit ? () => setLimit(limit * 2) : undefined} less={limit > first ? () => setLimit(first) : undefined} />
  </>;
}

export type BoardNeeds = Pick<NeedsYou, 'count' | 'asks' | 'runs' | 'runsFailed' | 'runsOff' | 'reloadRuns'>;

function Notice({ children, retry, open }: { children: React.ReactNode; retry?: () => void; open?: () => void }) {
  const { t } = useI18n();
  return <div role="status" className="flex flex-wrap items-center gap-2 typography-meta text-muted-foreground">
    <Icon name="alert" aria-hidden="true" className="size-4 shrink-0 text-status-warning" />
    <span className="min-w-0 flex-1">{children}</span>
    {retry ? <Button variant="outline" size="xs" className="pointer-coarse:min-h-9" onClick={retry}>{t('contextPanel.preview.actions.retry')}</Button> : null}
    {open ? <Button variant="outline" size="xs" className="pointer-coarse:min-h-9" onClick={open}>{t('subagents.panel.openSession')}</Button> : null}
  </div>;
}

function withoutAsking(board: Board, asks: NeedsYou['asks']): Board {
  const asking = new Set(asks.map(({ sessionId }) => sessionId));
  const sections = { ...board.sections };
  const stuckTasks = { ...board.stuckTasks };
  for (const name of ['stuck', 'agents'] as const) {
    const { items, total } = sections[name];
    const kept = items.filter(({ sessionId, task, state }) => {
      if (!sessionId || !asking.has(sessionId) || (task && state !== 'working')) return true;
      if (task) stuckTasks[task.poolId] = Math.max(0, (stuckTasks[task.poolId] ?? 0) - 1);
      return false;
    });
    if (kept.length < items.length) sections[name] = { ...sections[name], items: kept, total: total - items.length + kept.length };
  }
  return { ...board, sections, stuckTasks };
}

export function LeadTotal({ spend }: { spend: Board['spend'] }) {
  const { t, locale } = useI18n();
  if (spend.tokens === null) return null;
  const parts = [
    t('lead.board.total', { count: boardCount(spend.tokens, locale) }), spend.cost ? boardMoney(spend.cost, locale) : '',
    spend.own ? t('lead.board.own', { count: boardCount(spend.own, locale) }) : '',
    spend.missing ? t('lead.board.missing', { count: spend.missing.toLocaleString(locale) }) : '',
  ].filter(Boolean);
  return <p className="px-2 typography-micro tabular-nums text-muted-foreground" data-lead-total="">{parts.join(' · ')}</p>;
}

export function LeadBoard({ state, needs, needsYou, summary, squads, openSquad, ...rest }: Place & {
  state: LeadBoardState; needs: BoardNeeds; needsYou: React.ReactNode; summary: React.ReactNode; squads: Squad[]; openSquad: (poolId: string) => void;
}) {
  const { t } = useI18n();
  const date = useLeadDate();
  const [unfolded, unfold] = usePageValue('finished');
  const { data: read, failed, reload, missed } = state;
  const data = React.useMemo(() => read && withoutAsking(read, needs.asks), [read, needs.asks]);
  const names = React.useMemo(() => new Map(squads.map((pool) => [pool.poolId, squadTitle(pool, squads, t)])), [squads, t]);
  const { sessionId, directory, openTask, onNavigate } = rest;
  const now = useMinuteTickerNow(useLeadVisible() && data !== undefined);
  const latest = useLatestRef(openTask);
  const left = useLatestRef(onNavigate);
  const leaves = onNavigate !== undefined;
  const place = React.useMemo<Place>(() => ({ sessionId, directory, openTask: (task) => latest.current(task), onNavigate: leaves ? () => left.current?.() : undefined }), [sessionId, directory, leaves, latest, left]);
  if (!data) return <>
    {summary}
    {isVSCodeRuntime() ? <Notice>{t('lead.board.notInVSCode')}</Notice> : failed ? <Notice retry={reload}>{t('lead.board.failed')}</Notice> : <Spinner className="size-4" />}
    {needsYou}
  </>;
  const clock = Math.max(now, data.at);
  const { stuckTasks, sections } = data;
  const hiddenRuns = needs.runsOff && data.asking > 0;
  const unread = needs.runsFailed ? [...new Set([...data.unread, 'workflow runs'])] : data.unread;
  const readAgain = () => { needs.reloadRuns(); reload(); };
  const urgency = (pool: Squad) => (stuckTasks[pool.poolId] ? 0 : pool.running ? 1 : 2);
  const current = squads.filter((pool) => !isFinished(pool)).sort((a, b) => urgency(a) - urgency(b));
  const past = squads.filter(isFinished).sort((a, b) => (b.closedAt ?? Infinity) - (a.closedAt ?? Infinity) || 0);
  const finished = sections.finished.total + past.length;
  const empty = !needs.count && !hiddenRuns && !missed.length && data.complete && !unread.length && !squads.length && Object.values(sections).every(({ total }) => !total);
  const rows = (name: BoardSection) => <Rows name={name} board={data} state={state} names={names} now={clock} place={place} />;
  const group = (name: string, title: string, count: number, children: React.ReactNode) => (count ? <section data-lead-board={name}>
    <h3 className={heading}>{title}<Count value={count} /></h3>
    {children}
  </section> : null);
  return <div className="space-y-4 typography-meta">
    {summary}
    {failed ? <Notice retry={reload}>{t('lead.board.old', { time: date(data.at) })}</Notice> : null}
    {hiddenRuns ? <Notice>{t('lead.board.runsOff')}</Notice> : null}
    {missed.map((ask) => <Notice key={ask.sessionId} open={() => void openLeadSession(ask.sessionId, ask.nodeId, onNavigate)}>{t('lead.board.asksUnseen', { name: ask.title })}</Notice>)}
    {unread.length ? <Notice retry={needs.runsFailed ? readAgain : undefined}>{t('lead.board.unread', { sources: boardUnread(unread, t) })}</Notice>
      : data.complete ? null : <Notice>{t('lead.board.incomplete')}</Notice>}
    {needsYou}
    {empty ? <p className="px-2 text-muted-foreground">{t('lead.board.empty')}</p> : null}
    {group('stuck', t('lead.board.stuck'), sections.stuck.total, rows('stuck'))}
    {group('squads', t('lead.squad.title'), current.length,
      <Squads name="squads" squads={current} names={names} stuckTasks={stuckTasks} first={SQUADS_SHOWN} now={clock} open={openSquad} />)}
    {group('agents', t('chat.autocomplete.tabs.agents'), sections.agents.total, rows('agents'))}
    {finished ? <section data-lead-board="finished">
      <h3>
        <button type="button" aria-expanded={!!unfolded} onClick={() => unfold(unfolded ? 0 : 1)}
          className={cn(heading, 'rounded-md transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11')}>
          {t('lead.board.done')}<Count value={finished} />
          <Icon name={unfolded ? 'arrow-down-s' : 'arrow-right-s'} className="ms-auto size-4 shrink-0 text-muted-foreground" />
        </button>
      </h3>
      {unfolded ? <>
        {past.length ? <Squads name="finished-squads" squads={past} names={names} stuckTasks={stuckTasks} first={FINISHED_SQUADS_SHOWN} now={clock} open={openSquad} /> : null}
        {rows('finished')}
      </> : null}
    </section> : null}
  </div>;
}
