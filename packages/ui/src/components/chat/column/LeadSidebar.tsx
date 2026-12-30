import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import type { SquadQueue, SquadRow } from '@/hooks/usePoolDetails';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { SquadPage } from './LeadPool';
import { isFinished, squadTaskTitle, type Squad } from './squadLabels';
import type { OverviewWork } from './overviewWork';
import { squadList } from './squadList';
import { SquadStatusIcon } from './SquadStatusIcon';

const TASKS_SHOWN = 12;
const row = 'flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-start typography-meta text-foreground/80 transition-colors hover:bg-interactive-hover/50 hover:text-foreground aria-[current=page]:bg-interactive-selection aria-[current=page]:text-interactive-selection-foreground pointer-coarse:min-h-11';

function Item({ icon, title, count, active, onClick, warning, ...rest }: {
  icon: IconName; title: string; count?: string; active: boolean; onClick: () => void; warning?: boolean; 'data-lead-nav': string;
}) {
  return <button type="button" {...rest} aria-current={active ? 'page' : undefined} onClick={onClick} className={row} title={title}>
    <Icon name={warning ? 'error-warning' : icon} aria-hidden="true" className={cn('size-4 shrink-0', warning ? 'text-status-warning' : 'text-muted-foreground')} />
    <bdi className="min-w-0 flex-1 truncate">{title}</bdi>
    {count ? <bdi className="shrink-0 typography-micro tabular-nums text-muted-foreground">{count}</bdi> : null}
  </button>;
}

const bringIntoView = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest' });

function TaskList({ tasks, selected, open }: { tasks: SquadRow[]; selected: string; open: (key: string) => void }) {
  const { t } = useI18n();
  const [limit, setLimit] = React.useState(TASKS_SHOWN);
  const ordered = React.useMemo(() => squadList(tasks).groups.flatMap((group) => group.tasks), [tasks]);
  const current = tasks.find(({ key }) => key === selected);
  const listed = ordered.slice(0, limit);
  const shown = current && !listed.includes(current) ? [...listed, current] : listed;
  return <>
    <ul className="ms-4 border-s border-edge-muted ps-1">{shown.map((task) => {
      const title = squadTaskTitle(task, tasks, t);
      return <li key={task.key}>
        <button type="button" ref={task.key === selected ? bringIntoView : undefined} data-lead-nav-task={task.key} aria-current={task.key === selected ? 'page' : undefined} onClick={() => open(task.key)} className={row} title={title}>
          <SquadStatusIcon task={task} />
          <bdi className="min-w-0 flex-1 truncate">{title}</bdi>
        </button>
      </li>;
    })}</ul>
    {ordered.length > limit ? <Button variant="ghost" size="xs" className="ms-6" onClick={() => setLimit(limit * 2)}>{t('inlineComment.actions.showMore')}</Button> : null}
  </>;
}

export type LeadPage = 'overview' | 'brief' | 'review' | SquadPage;

export function LeadSidebar({ title, page, work, queue, brief, review, select }: {
  title: string; page: LeadPage; work: OverviewWork; queue: SquadQueue; brief: boolean; review?: boolean; select: (page: LeadPage) => void;
}) {
  const { t, locale } = useI18n();
  const [unfolded, unfold] = React.useState(false);
  const entry = page === 'overview' || page === 'brief' || page === 'review' ? undefined : page.entry;
  const { open, past, names, problem } = work;
  const pastShown = unfolded ? past : past.filter(({ poolId }) => poolId === entry?.poolId);
  const squad = (pool: Squad) => {
    const { poolId, done, total } = pool;
    const active = poolId === entry?.poolId;
    const finished = isFinished(pool);
    return <li key={poolId}>
      <Item data-lead-nav={poolId} icon="group" title={names.get(poolId) ?? poolId} warning={problem(pool)} active={active && !entry.key}
        count={finished ? undefined : `${done.toLocaleString(locale)}/${total.toLocaleString(locale)}`}
        onClick={() => select({ squads: true, entry: { poolId, view: 'tasks' } })} />
      {active && entry.key && queue.data ? <TaskList key={poolId} tasks={queue.data.tasks} selected={entry.key}
        open={(key) => select({ squads: true, entry: { poolId, key, view: 'tasks' } })} /> : null}
    </li>;
  };
  const caption = 'flex min-h-8 w-full items-center gap-1.5 px-2 text-start typography-meta text-muted-foreground';
  return <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-1.5 py-2" disableHorizontal>
    <nav className="space-y-3" aria-label={title}>
      <div>
        <Item data-lead-nav="overview" icon="stack" title={title} active={page === 'overview'} onClick={() => select('overview')} />
        {brief ? <Item data-lead-nav="brief" icon="file-text" title={t('lead.brief')} active={page === 'brief'} onClick={() => select('brief')} /> : null}
        {review ? <Item data-lead-nav="review" icon="compass-3" title={t('lead.review')} active={page === 'review'} onClick={() => select('review')} /> : null}
      </div>
      {open.length ? <section>
        <h3 className={caption}>{t('lead.squad.title')}</h3>
        <ul>{open.map(squad)}</ul>
      </section> : null}
      {past.length ? <section>
        <h3><button type="button" aria-expanded={unfolded} onClick={() => unfold(!unfolded)}
          className={cn(caption, 'rounded-md transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11')}>
          {t('lead.board.done')}<bdi className="typography-micro tabular-nums">{t(past.length === 1 ? 'lead.board.squad' : 'lead.board.squads', { count: past.length.toLocaleString(locale) })}</bdi>
          <Icon name={unfolded ? 'arrow-down-s' : 'arrow-right-s'} aria-hidden="true" className="ms-auto size-4 shrink-0" />
        </button></h3>
        {pastShown.length ? <ul>{pastShown.map(squad)}</ul> : null}
      </section> : null}
    </nav>
  </ScrollableOverlay>;
}
