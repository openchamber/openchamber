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
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { cn } from '@/lib/utils';
import { openWorkflowRunInPanel } from '@/lib/workflows/panel';
import { useConfigStore } from '@/stores/useConfigStore';
import { boardAge, boardAgo, boardCause, boardCount, boardMoney, boardUnread } from './boardText';
import { LeadCosts } from './LeadCosts';
import { openLeadSession } from './openLeadSession';
import { useLeadDate } from './useLeadDate';

const NEWEST = 3;
const NEAR_LIMIT = 0.8;
const looks = {
  stuck: { icon: 'error-warning', color: 'text-status-warning' },
  working: { icon: 'record-circle', color: 'text-status-info' },
  landing: { icon: 'git-merge', color: 'text-status-info' },
  planned: { icon: 'checkbox-blank-circle', color: 'text-muted-foreground' },
  done: { icon: 'checkbox-circle', color: 'text-status-success' },
  dropped: { icon: 'close-circle', color: 'text-muted-foreground' },
} satisfies Record<BoardSection, { icon: IconName; color: string }>;
const TILES = ['stuck', 'working', 'landing', 'planned', 'done'] as const;

type OpenTask = (task: NonNullable<BoardRow['task']>) => void;
type Place = { sessionId: string; directory: string; openTask: OpenTask; onNavigate?: () => void };

function useModelName(model: string | null) {
  const slash = model?.indexOf('/') ?? -1;
  const providerId = slash < 0 ? undefined : model?.slice(0, slash);
  const provider = useConfigStore((state) => state.providers.find((item) => item.id === providerId));
  return model ? getProviderModelDisplayName(provider, model.slice(slash + 1).split('#')[0]) : '';
}

function openerOf({ kind, id, task, sessionId, nodeId }: BoardRow, place: Place) {
  if (task) return () => place.openTask(task);
  if (kind === 'run') {
    if (isVSCodeRuntime()) return undefined;
    return () => {
      place.onNavigate?.();
      void openWorkflowRunInPanel(place.directory, place.sessionId, id);
    };
  }
  return sessionId ? () => openLeadSession(sessionId, nodeId, place.onNavigate) : undefined;
}

const Row = React.memo(function Row({ row, section, now, place }: { row: BoardRow; section: BoardSection; now: number; place: Place }) {
  const { t, locale } = useI18n();
  const model = useModelName(row.model);
  const { icon, color } = looks[section];
  const done = section === 'done';
  const cause = done ? '' : boardCause(row, now, locale, t);
  const { tokens, limit, cost } = row;
  const spent = tokens === null || (tokens === 0 && row.attempts === 0) ? '' : limit === null ? t('lead.board.tokens', { count: boardCount(tokens, locale) })
    : t('lead.board.tokensOf', { count: boardCount(tokens, locale), limit: boardCount(limit, locale) });
  const near = !done && tokens !== null && limit !== null && tokens >= limit * NEAR_LIMIT;
  const facts = [
    model, row.machine ?? '',
    !done && row.attempts > 1 ? t('lead.squad.attempt', { number: row.attempts }) : '',
  ].filter(Boolean);
  const open = openerOf(row, place);
  const content = <>
    <Icon name={icon} aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', color)} />
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline gap-2">
        <bdi className={cn('oc-ui-start-align line-clamp-2 min-w-0 flex-1', done ? 'text-foreground/80' : 'font-medium text-foreground')}>{row.title}</bdi>
        {row.since !== null ? <span className="shrink-0 typography-micro tabular-nums text-muted-foreground">{done ? boardAgo(t, row.since, now) : boardAge(now - row.since, locale)}</span> : null}
      </span>
      {cause ? <span dir="auto" className="oc-ui-start-align line-clamp-2 text-[var(--oc-text-intermediate)]">{cause}</span> : null}
      {!done && row.said ? <span dir="auto" className="oc-ui-start-align line-clamp-2 text-muted-foreground">{row.said}</span> : null}
      {facts.length || spent ? <span className="mt-0.5 flex flex-wrap items-center gap-x-1 typography-micro tabular-nums text-muted-foreground">
        {facts.map((fact, index) => <span key={fact}>{index ? '· ' : ''}<bdi>{fact}</bdi></span>)}
        {spent ? <span className={cn(near && 'text-status-warning')}>{facts.length ? '· ' : ''}{spent}{cost ? ` · ${boardMoney(cost, locale)}` : ''}</span> : null}
      </span> : null}
    </span>
    {open ? <Icon name="arrow-right-s" aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : null}
  </>;
  const layout = 'flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-2 text-start pointer-coarse:min-h-11';
  return <li data-board-row={row.id}>
    {open ? <button type="button" onClick={open} className={cn(layout, 'transition-colors hover:bg-interactive-hover focus-visible:bg-interactive-hover')}>{content}</button>
      : <div className={layout}>{content}</div>}
  </li>;
});

const heading = 'flex min-h-8 w-full items-center gap-1.5 px-2 text-start typography-meta font-medium text-[var(--oc-text-intermediate)]';

function Section({ name, board, state, now, place }: { name: BoardSection; board: Board; state: LeadBoardState; now: number; place: Place }) {
  const { t, locale } = useI18n();
  const [shown, setShown] = usePageValue('dropped');
  const { total, more, items } = board.sections[name];
  if (!total) return null;
  const expanded = state.expanded(name);
  const folded = name === 'dropped' && !shown;
  const rows = name === 'done' && !expanded ? items.slice(0, NEWEST) : items;
  const title = <>
    <span>{t(`lead.board.${name}`)}</span>
    <bdi className="oc-tile-inset rounded-full px-1.5 py-0.5 typography-micro tabular-nums text-muted-foreground">{total.toLocaleString(locale)}</bdi>
  </>;
  return <section data-lead-board={name} className="scroll-mt-2">
    <h3>
      {name === 'dropped' ? <button type="button" aria-expanded={!folded} onClick={() => setShown(folded ? 1 : 0)}
        className={cn(heading, 'rounded-md transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11')}>
        {title}<Icon name={folded ? 'arrow-right-s' : 'arrow-down-s'} className="ms-auto size-4 shrink-0 text-muted-foreground" />
      </button> : <span className={heading}>{title}</span>}
    </h3>
    {folded ? null : <>
      <ul>{rows.map((row) => <Row key={row.id} row={row} section={name} now={now} place={place} />)}</ul>
      {more || rows.length < items.length || expanded ? <div className="flex gap-1 ps-6">
        {more || rows.length < items.length ? <Button variant="ghost" size="sm" className="pointer-coarse:min-h-9" data-board-more={name} onClick={() => state.more(name)}>{t('inlineComment.actions.showMore')}</Button> : null}
        {expanded ? <Button variant="ghost" size="sm" className="pointer-coarse:min-h-9" onClick={() => state.less(name)}>{t('inlineComment.actions.showLess')}</Button> : null}
      </div> : null}
    </>}
  </section>;
}

export type BoardNeeds = Pick<NeedsYou, 'count' | 'asks' | 'runs' | 'runsFailed' | 'runsOff' | 'reloadRuns'>;

function Tiles({ board, needs, needsKnown }: { board: Board; needs: number; needsKnown: boolean }) {
  const { t, locale } = useI18n();
  const sure = board.complete && board.unread.length === 0;
  const go = (name: string, from: HTMLElement) => from.closest('[data-lead-page]')?.querySelector(`[data-lead-board="${name}"]`)?.scrollIntoView({ block: 'start' });
  const tiles = [
    { name: 'needs', count: needs, label: t('chat.leadDigest.needsYou'), known: needsKnown },
    ...TILES.map((name) => ({ name, count: board.sections[name].total, label: t(`lead.board.${name}`), known: sure })),
  ];
  return <div className="grid grid-cols-3 gap-1 @min-[34rem]:grid-cols-6">
    {tiles.map(({ name, count, label, known }) => <button key={name} type="button" data-board-tile={name} disabled={!count} onClick={(event) => go(name, event.currentTarget)}
      className="flex min-w-0 flex-col items-start rounded-lg px-2 py-1.5 text-start transition-colors enabled:hover:bg-interactive-hover pointer-coarse:min-h-11">
      <span className={cn('typography-ui-header font-semibold tabular-nums', !count ? 'text-muted-foreground' : name === 'needs' || name === 'stuck' ? 'text-status-warning' : 'text-foreground')}>
        {count || known ? count.toLocaleString(locale) : '—'}
      </span>
      <span className="line-clamp-2 typography-micro text-muted-foreground">{label}</span>
    </button>)}
  </div>;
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

const ASKED_ELSEWHERE = ['stuck', 'working', 'landing', 'planned'] as const;

function withoutAsking(board: Board, asks: NeedsYou['asks']): Board {
  const asking = new Set(asks.map(({ sessionId }) => sessionId));
  const sections = { ...board.sections };
  for (const name of ASKED_ELSEWHERE) {
    const { items, total } = sections[name];
    const kept = items.filter(({ sessionId, task, state }) => !sessionId || !asking.has(sessionId) || (task && state !== 'working' && state !== 'returned'));
    if (kept.length < items.length) sections[name] = { ...sections[name], items: kept, total: total - items.length + kept.length };
  }
  return { ...board, sections };
}

export function LeadBoard({ state, needs, needsYou, summary, ...rest }: Place & {
  state: LeadBoardState; needs: BoardNeeds; needsYou: React.ReactNode; summary: React.ReactNode;
}) {
  const { t } = useI18n();
  const date = useLeadDate();
  const { data: read, failed, reload, missed } = state;
  const data = React.useMemo(() => read && withoutAsking(read, needs.asks), [read, needs.asks]);
  const { sessionId, directory, openTask, onNavigate } = rest;
  const now = useMinuteTickerNow(useLeadVisible() && data !== undefined);
  const latest = useLatestRef(openTask);
  const left = useLatestRef(onNavigate);
  const place = React.useMemo<Place>(() => ({ sessionId, directory, openTask: (task) => latest.current(task), onNavigate: () => left.current?.() }), [sessionId, directory, latest, left]);
  if (!data) return <>
    {isVSCodeRuntime() ? <Notice>{t('lead.board.notInVSCode')}</Notice> : failed ? <Notice retry={reload}>{t('lead.board.failed')}</Notice> : <Spinner className="size-4" />}
    {needsYou}
    {summary}
  </>;
  const clock = Math.max(now, data.at);
  const sections = Object.values(data.sections);
  const hiddenRuns = needs.runsOff && data.asking > 0;
  const needsKnown = !hiddenRuns && !needs.runsFailed && !missed.length;
  const unread = needs.runsFailed ? [...new Set([...data.unread, 'workflow runs'])] : data.unread;
  const readAgain = () => { needs.reloadRuns(); reload(); };
  const empty = !needs.count && needsKnown && data.complete && !data.unread.length && sections.every(({ total }) => !total);
  const section = (name: BoardSection) => <Section key={name} name={name} board={data} state={state} now={clock} place={place} />;
  return <div className="space-y-4 typography-meta">
    {failed ? <Notice retry={reload}>{t('lead.board.old', { time: date(data.at) })}</Notice> : null}
    {hiddenRuns ? <Notice>{t('lead.board.runsOff')}</Notice> : null}
    {missed.map((ask) => <Notice key={ask.sessionId} open={() => openLeadSession(ask.sessionId, ask.nodeId, onNavigate)}>{t('lead.board.asksUnseen', { name: ask.title })}</Notice>)}
    {unread.length ? <Notice retry={needs.runsFailed ? readAgain : undefined}>{t('lead.board.unread', { sources: boardUnread(unread, t) })}</Notice>
      : data.complete ? null : <Notice>{t('lead.board.incomplete')}</Notice>}
    <section className="oc-tile space-y-3 rounded-[0.65rem] px-2 py-3" data-lead-totals="">
      <Tiles board={data} needs={needs.count} needsKnown={needsKnown} />
      <LeadCosts board={data} saveCap={state.saveCap} askers={needs.runs.map((run) => run.sessionId)} />
    </section>
    {needsYou}
    {empty ? <p className="px-2 text-muted-foreground">{t('lead.board.empty')}</p> : null}
    {(['stuck', 'working', 'landing', 'planned', 'done', 'dropped'] as const).map(section)}
    {summary}
  </div>;
}
