import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { useLatestRef } from '@/hooks/useLatestRef';
import type { BoardRow, BoardSection, LeadBoard as Board, LeadBoardState } from '@/hooks/useLeadBoard';
import { useLeadVisible } from '@/hooks/useLeadOverview';
import { usePageValue } from '@/hooks/useLeadPages';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { openWorkflowRunInPanel } from '@/lib/workflows/panel';
import { boardAge, boardAgo, boardCause, boardCount, boardMoney, boardUnread } from './boardText';
import { openLeadSession } from './openLeadSession';
import type { Squad } from './squadLabels';
import { squadProgress, type BoardNeeds, type OverviewWork } from './overviewWork';
import { useLeadDate } from './useLeadDate';

const CURRENT_SHOWN = 12;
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
  return sessionId ? () => void openLeadSession({ sessionId, nodeId }, place.onNavigate) : undefined;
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
  if (state === 'failed') return { icon: 'close-circle', color: 'text-status-error' };
  if (section === 'stuck') return { icon: 'error-warning', color: 'text-status-warning' };
  if (section === 'finished') return state === 'dropped' ? { icon: 'close-circle', color: 'text-muted-foreground' } : { icon: 'checkbox-circle', color: 'text-status-success' };
  return state === 'working' ? { icon: 'record-circle', color: 'text-status-info' } : { icon: 'checkbox-blank-circle', color: 'text-muted-foreground' };
};

const Row = React.memo(function Row({ row, section, squad, now, place }: { row: BoardRow; section: BoardSection; squad?: string; now: number; place: Place }) {
  const { t, locale } = useI18n();
  const finished = section === 'finished' || section === 'runs';
  const dropped = row.state === 'dropped';
  const cause = boardCause(row, now, locale, t) || (dropped ? t('chat.statusRow.todo.status.cancelled') : finished ? '' : t('chat.leadDigest.track.working'));
  const note = row.state === 'done' ? t('chat.leadDigest.track.done') : finished && !dropped && row.state !== 'failed' ? '' : cause;
  const look = lookOf(finished ? 'finished' : section, row.state);
  return <Line {...look} icon={row.kind === 'run' && section !== 'stuck' ? 'flow-chart' : look.icon} data-board-row={row.id} title={row.title} quiet={finished} open={openerOf(row, place)}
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

function Rows({ name, sections, state, names, now, place }: { name: BoardSection; sections: Board['sections']; state: LeadBoardState; names: SquadNames; now: number; place: Place }) {
  const [limit, setLimit] = usePageValue(`${name}:limit`, 10);
  const section = sections[name];
  if (!section) return null;
  const { more, items } = section;
  const shown = name === 'finished' ? items.slice(0, limit) : items;
  return <>
    <ul>{shown.map((row) => <Row key={row.id} row={row} section={name} squad={row.task ? names.get(row.task.poolId) : undefined} now={now} place={place} />)}</ul>
    <More name={name} more={more || shown.length < items.length ? () => { setLimit(limit * 2); if (more) state.more(name); } : undefined}
      less={state.expanded(name) || limit > 10 ? () => { setLimit(10); if (state.expanded(name)) state.less(name); } : undefined} />
  </>;
}

function WorkList({ finished, work, state, place, now, open }: {
  finished?: boolean; work: OverviewWork; state: LeadBoardState; place: Place; now: number; open: (poolId: string) => void;
}) {
  const { t, locale } = useI18n();
  const { names, data, past, current } = work;
  const items = finished ? past : current;
  const first = finished ? FINISHED_SQUADS_SHOWN : CURRENT_SHOWN;
  const name = finished ? 'finished-squads' : 'progress';
  const [limit, setLimit] = usePageValue(`${name}:limit`, first);
  const moreAgents = !finished && data?.sections.agents.more;
  const more = () => {
    setLimit(limit * 2);
    if (moreAgents) state.more('agents');
  };
  const less = () => {
    setLimit(first);
    if (!finished && state.expanded('agents')) state.less('agents');
  };
  return <>
    <ul>{items.slice(0, limit).map((pool) => {
      if (!('poolId' in pool)) return <Row key={pool.id} row={pool} section="agents" now={now} place={place} />;
      const { poolId, closedAt } = pool;
      const { note, warning } = squadProgress(pool, work, { t, locale });
      return <Line key={poolId} data-lead-pool={poolId} icon="group" color={finished ? 'text-muted-foreground' : 'text-status-info'} title={names.get(poolId) ?? poolId} quiet={finished}
        note={note} warning={warning}
        time={closedAt === undefined ? undefined : boardAgo(t, closedAt, now)} open={() => open(poolId)} />;
    })}</ul>
    <More name={name} more={items.length > limit || moreAgents ? more : undefined} less={limit > first ? less : undefined} />
  </>;
}

function FinishedCounts({ past, agents, runs }: { past: Squad[]; agents: number; runs: number }) {
  const { t, locale } = useI18n();
  const number = (n: number) => n.toLocaleString(locale);
  const total = past.reduce((sum, pool) => sum + pool.total, 0);
  const done = past.reduce((sum, pool) => sum + pool.done, 0);
  const parts = [
    past.length && t(past.length === 1 ? 'lead.board.squad' : 'lead.board.squads', { count: number(past.length) }),
    total && t(total === 1 ? 'lead.board.task' : 'lead.board.tasks', { done: number(done), total: number(total) }),
    agents && t(agents === 1 ? 'lead.board.agent' : 'lead.board.agents', { count: number(agents) }),
    runs && t(runs === 1 ? 'lead.board.run' : 'lead.board.runs', { count: number(runs) }),
  ];
  return <span className="min-w-0 font-normal tabular-nums text-muted-foreground">{parts.filter(Boolean).join(' · ')}</span>;
}

function Notice({ children, retry, open }: { children: React.ReactNode; retry?: () => void; open?: () => void }) {
  const { t } = useI18n();
  return <div role="status" className="flex flex-wrap items-center gap-2 typography-meta text-muted-foreground">
    <Icon name="alert" aria-hidden="true" className="size-4 shrink-0 text-status-warning" />
    <span className="min-w-0 flex-1">{children}</span>
    {retry ? <Button variant="outline" size="xs" className="pointer-coarse:min-h-9" onClick={retry}>{t('contextPanel.preview.actions.retry')}</Button> : null}
    {open ? <Button variant="outline" size="xs" className="pointer-coarse:min-h-9" onClick={open}>{t('subagents.panel.openSession')}</Button> : null}
  </div>;
}

export function LeadTotal({ spend }: { spend: Board['spend'] }) {
  const { t, locale } = useI18n();
  if (spend.tokens === null) return null;
  const parts = [
    t(spend.missing ? 'lead.board.minimum' : 'lead.board.total', { count: spend.missing ? spend.tokens.toLocaleString(locale) : boardCount(spend.tokens, locale) }),
    spend.own ? t('lead.board.own', { count: boardCount(spend.own, locale) }) : '',
    spend.cost ? boardMoney(spend.cost, locale) : '',
  ].filter(Boolean);
  return <p className="px-2 typography-micro tabular-nums text-muted-foreground" data-lead-total="">{parts.join(' · ')}</p>;
}

export function LeadBoard({ state, needs, needsYou, summary, work, openSquad, ...rest }: Place & {
  state: LeadBoardState; needs: BoardNeeds; needsYou: React.ReactNode; summary: React.ReactNode; work: OverviewWork; openSquad: (poolId: string) => void;
}) {
  const { t, locale } = useI18n();
  const date = useLeadDate();
  const [unfolded, unfold] = usePageValue('finished');
  const [showAgents, toggleAgents] = usePageValue('finished-agents');
  const { failed, reload, missed } = state;
  const { data, names, past, sections } = work;
  const { sessionId, directory, openTask, onNavigate } = rest;
  const now = useMinuteTickerNow(useLeadVisible());
  const latest = useLatestRef(openTask);
  const left = useLatestRef(onNavigate);
  const leaves = onNavigate !== undefined;
  const place = React.useMemo<Place>(() => ({ sessionId, directory, openTask: (task) => latest.current(task), onNavigate: leaves ? () => left.current?.() : undefined }), [sessionId, directory, leaves, latest, left]);
  const clock = Math.max(now, data?.at ?? 0);
  const hiddenRuns = needs.runsOff && !!data?.asking;
  const unread = data && needs.runsFailed ? [...new Set([...data.unread, 'workflow runs'])] : data?.unread ?? [];
  const readAgain = () => { needs.reloadRuns(); reload(); };
  const agents = sections.finished.total;
  const runs = sections.runs?.total ?? 0;
  const finished = agents + runs + past.length;
  const empty = !needs.count && !hiddenRuns && !missed.length && data?.complete && !unread.length && !names.size && Object.values(sections).every(section => !section?.total);
  const list = { work, state, place, now: clock, open: openSquad };
  const rows = (name: BoardSection) => <Rows name={name} sections={sections} state={state} names={names} now={clock} place={place} />;
  const group = (name: string, title: string, count: number, children: React.ReactNode) => (count ? <section data-lead-board={name}>
    <h3 className={heading}>{title}<Count value={count} /></h3>
    {children}
  </section> : null);
  return <div className="space-y-4 typography-meta">
    {summary}
    {!data ? isVSCodeRuntime() ? <Notice>{t('lead.board.notInVSCode')}</Notice> : failed ? <Notice retry={reload}>{t('lead.board.failed')}</Notice> : <Spinner className="size-4" />
      : failed ? <Notice retry={reload}>{t('lead.board.old', { time: date(data.at) })}</Notice> : null}
    {hiddenRuns ? <Notice>{t('lead.board.runsOff')}</Notice> : null}
    {missed.map((ask) => <Notice key={ask.sessionId} open={() => void openLeadSession(ask, onNavigate)}>{t('lead.board.asksUnseen', { name: ask.title })}</Notice>)}
    {unread.length ? <Notice retry={needs.runsFailed ? readAgain : undefined}>{t('lead.board.unread', { sources: boardUnread(unread, t) })}</Notice>
      : data && !data.complete ? <Notice>{t('lead.board.incomplete')}</Notice> : null}
    {needsYou}
    {empty ? <p className="px-2 text-muted-foreground">{t('lead.board.empty')}</p> : null}
    {group('stuck', t('lead.board.stuck'), sections.stuck.total, rows('stuck'))}
    {group('progress', t('lead.board.progress'), work.count, <WorkList {...list} />)}
    {finished ? <section data-lead-board="finished">
      <h3>
        <button type="button" aria-expanded={!!unfolded} onClick={() => unfold(unfolded ? 0 : 1)}
          className={cn(heading, 'rounded-md transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11')}>
          <span className="shrink-0">{t('lead.board.done')}</span><FinishedCounts past={past} agents={agents} runs={runs} />
          <Icon name={unfolded ? 'arrow-down-s' : 'arrow-right-s'} className="ms-auto size-4 shrink-0 text-muted-foreground" />
        </button>
      </h3>
      {unfolded ? <>
        {past.length ? <WorkList {...list} finished /> : null}
        {runs ? rows('runs') : null}
        {agents ? <>
          <button type="button" aria-expanded={!!showAgents} onClick={() => toggleAgents(showAgents ? 0 : 1)}
            className="flex min-h-8 items-center gap-1.5 px-2 text-start text-muted-foreground hover:text-foreground pointer-coarse:min-h-11">
            <Icon name={showAgents ? 'arrow-down-s' : 'arrow-right-s'} className="size-4 shrink-0" aria-hidden="true" />
            {showAgents ? t('inlineComment.actions.showLess') : t(agents === 1 ? 'lead.board.showAgent' : 'lead.board.showAgents', { count: agents.toLocaleString(locale) })}
          </button>
          {showAgents ? rows('finished') : null}
        </> : null}
      </> : null}
    </section> : null}
  </div>;
}
