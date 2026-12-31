import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { messagesSchema, taskSchema, usePoolDetails, type SquadQueue, type PoolRequest, type SquadRow } from '@/hooks/usePoolDetails';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { SortableTabsStrip } from '@/components/ui/sortable-tabs-strip';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { useLeadVisible } from '@/hooks/useLeadOverview';
import { usePageValue } from '@/hooks/useLeadPages';
import { boardAge, boardAgo, boardCause } from './boardText';
import { Line } from './LeadBoard';
import { SquadChart } from './SquadChart';
import { SquadTask } from './SquadTask';
import { squadOutcome, squadTaskTitle, squadTitle, storedPoolId, type Squad } from './squadLabels';
import { squadList, type SquadGroup } from './squadList';
import { squadLook, squadStatusText } from './squadStatus';
import { useLeadDate } from './useLeadDate';
import { LeadDisclosure } from './LeadSection';

const views = ['tasks', 'graph', 'time', 'messages'] as const;
type View = typeof views[number];
type Entry = { poolId: string; view: View; key?: string };
export type SquadPage = { squads: true; entry: Entry };
type Props = {
  pools: Squad[]; page: SquadPage; queue: SquadQueue; replace: (page: SquadPage) => void; navigate: (page: SquadPage, from?: string) => void;
  sessionId: string; directory: string; status: (state: string) => string;
  open: (sessionId: string, messageId?: string, machineId?: string) => void;
};
const TASKS_SHOWN = 20;

function ReadState({ failed, reload, loading }: { failed: boolean; reload: () => void; loading: boolean }) {
  const { t } = useI18n();
  if (failed) return <div role="status" className="flex flex-wrap items-center gap-2 py-2 text-muted-foreground">
    {t('lead.poolUnavailable')}
    <Button variant="outline" size="sm" onClick={reload}>{t('contextPanel.preview.actions.retry')}</Button>
  </div>;
  return loading ? <Spinner className="my-2 size-4" /> : null;
}

function Progress({ pool }: { pool: Squad }) {
  const { done, running, blocked, total } = pool;
  if (!total) return null;
  const parts = [[done, 'bg-status-success'], [running, 'bg-status-info'], [blocked, 'bg-status-warning']] as const;
  return <div aria-hidden="true" className="oc-tile-inset flex h-1.5 gap-px overflow-hidden rounded-full">
    {parts.map(([count, color]) => count ? <span key={color} className={cn('min-w-1', color)} style={{ width: `${(count / total) * 100}%` }} /> : null)}
  </div>;
}

function Summary({ pool, props }: { pool: Squad; props: Props }) {
  const { t } = useI18n();
  const date = useLeadDate();
  const title = squadTitle(pool, t);
  const { closedAt, state, running, blocked } = pool;
  const idle = state !== 'done' && (!running || state !== 'running') ? props.status(state) : '';
  const facts = [
    t('lead.squad.progress', { done: pool.done, total: pool.total }),
    running ? t('chat.leadDigest.summary.working', { count: running }) : '',
    closedAt === undefined ? idle : `${t('references.picker.state.closed')} ${date(closedAt)}`,
  ].filter(Boolean).join(' · ');
  return <header className="space-y-2 px-2">
    <h3 dir="auto" className="oc-ui-start-align typography-ui-label font-semibold">{title}</h3>
    <Progress pool={pool} />
    <p className="typography-micro tabular-nums text-muted-foreground">
      {facts}{blocked ? <span className="text-status-warning"> · {t('chat.goal.status.blocked')}: {blocked}</span> : null}
    </p>
    {pool.goal !== title ? <LeadDisclosure id="goal" title={t('lead.squad.goal')}>
      <p dir="auto" className="oc-ui-start-align whitespace-pre-wrap">{pool.goal}</p>
    </LeadDisclosure> : null}
  </header>;
}

const TeamMessage = React.memo(function TeamMessage({ from, to, at, text }: { from: string; to: string; at: number; text: string }) {
  const date = useLeadDate();
  return <article className="space-y-1">
    <header className="flex items-start gap-2 typography-micro text-muted-foreground">
      <span className="min-w-0 flex-1">
        <bdi>{from}</bdi>{' '}<Icon name="arrow-right" className="inline-block size-3.5 align-text-bottom" />{' '}<bdi>{to}</bdi>
      </span>
      <time className="shrink-0 tabular-nums">{date(at)}</time>
    </header>
    <p dir="auto" className="oc-ui-start-align whitespace-pre-wrap">{text}</p>
  </article>;
});

const Messages = React.memo(function Messages({ request, directory, tasks }: { request: PoolRequest; directory: string; tasks: SquadRow[] }) {
  const { t } = useI18n();
  const { data, failed, reload } = usePoolDetails(request, directory, messagesSchema);
  const names = new Map(tasks.map(task => [task.key, squadTaskTitle(task, t)]));
  return <>
    <ReadState failed={failed} reload={reload} loading={!data} />
    {data?.messages.length === 0 && !failed ? <p className="text-muted-foreground">{t('lead.squad.noMessages')}</p> : null}
    {data?.messages.map(message => {
      const to = message.to.task ?? message.to.agent ?? message.to.role ?? message.to.group;
      const targets = to ? [to] : message.to.tasks?.length ? message.to.tasks : message.recipients;
      const { peer } = message;
      return <TeamMessage key={message.id} from={peer?.incoming ? peer.title : names.get(message.from) ?? message.from}
        to={peer && message.to.agent === 'lead' ? t('sessions.sidebar.session.leadMark') + (peer.incoming ? '' : ` (${peer.title})`)
          : peer && !peer.incoming ? peer.title : targets.map(key => names.get(key) ?? key).join(', ')} at={message.at} text={message.text} />;
    })}
  </>;
});

type QueueData = NonNullable<SquadQueue['data']>;
type Select = (key: string, poolId?: string) => void;
function Detail({ request, props, task, select }: { request: QueueData; props: Props; task: SquadRow; select: Select }) {
  const detail = request.details;
  const supplied = detail?.key === task.key && detail.poolId === request.poolId && detail.sessionId === request.sessionId
    && detail.revision === request.revision ? detail : undefined;
  const { data, failed, reload } = usePoolDetails(request, props.directory, taskSchema, task.key, undefined, supplied);
  return <>
    <ReadState failed={failed} reload={reload} loading={!data || data.revision < request.revision} />
    {data && data.revision >= request.revision ? <SquadTask task={task} details={data} tasks={request.tasks} pools={props.pools}
      directory={props.directory} open={props.open} select={select} status={props.status} /> : null}
  </>;
}

type Rows = { tasks: SquadRow[]; checks: ReadonlyMap<string, SquadRow>; status: Props['status']; select: Select };

function TaskLine({ task, tasks, checks, status, select, now }: Rows & { task: SquadRow; now: number }) {
  const { t, locale } = useI18n();
  const { key, state, question, reason, waiting, outcome, intervals } = task;
  const run = intervals?.at(-1);
  const startedAt = run?.startedAt ?? task.startedAt;
  const finishedAt = task.finishedAt ?? run?.finishedAt;
  const check = checks.get(key);
  const next = tasks.find((item) => item.key === waiting[0]);
  const note = state === 'blocked' ? question || reason
    : state === 'queued' ? task.reasons ? task.reasons.map(cause => boardCause({ cause, state: 'planned' }, now, locale, t)).join(' · ') || t('lead.board.cause.ready')
      : next && `${t('lead.poolWaiting')}: ${squadTaskTitle(next, t)}`
    : state === 'done' && outcome && outcome !== 'pass' ? squadOutcome(outcome, t) : '';
  const checked = check ? `${t('lead.squad.verification')}: ${squadStatusText(check, t, status)}` : '';
  const at = state === 'running' ? startedAt : finishedAt;
  const time = at === undefined ? undefined : state === 'running' ? boardAge(now - at, locale) : state === 'done' ? boardAgo(t, at, now) : undefined;
  const { icon, color } = squadLook(task);
  return <Line data-pool-task={key} icon={icon} color={color} title={squadTaskTitle(task, t)} quiet={state === 'done' || state === 'cancelled'}
    note={note || checked ? <bdi>{[note, checked].filter(Boolean).join(' · ')}</bdi> : undefined}
    warning={state === 'blocked' && task.escalated ? t('chat.leadDigest.track.needsLead') : undefined}
    time={time} open={() => select(key)} />;
}

function Group({ group, folds, now, ...rows }: Rows & { group: SquadGroup; folds: boolean; now: number }) {
  const { t, locale } = useI18n();
  const { state, tasks } = group;
  const [open, setOpen] = usePageValue(`${state}:open`, 0);
  const shown = !folds || !!open;
  const [limit, setLimit] = usePageValue(state, TASKS_SHOWN);
  const heading = 'flex min-h-8 w-full items-center gap-1.5 px-2 text-start typography-meta font-medium text-[var(--oc-text-intermediate)]';
  const title = <>{rows.status(state)}<bdi className="oc-tile-inset rounded-full px-1.5 py-0.5 typography-micro tabular-nums text-muted-foreground">{tasks.length.toLocaleString(locale)}</bdi></>;
  return <section data-squad-group={state}>
    <h4>{folds ? <button type="button" aria-expanded={shown} onClick={() => setOpen(open ? 0 : 1)}
      className={cn(heading, 'rounded-md transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11')}>
      {title}<Icon name={open ? 'arrow-down-s' : 'arrow-right-s'} className="ms-auto size-4 shrink-0 text-muted-foreground" />
    </button> : <span className={heading}>{title}</span>}</h4>
    {shown ? <>
      <ul>{tasks.slice(0, limit).map((task) => <TaskLine key={task.key} {...rows} task={task} now={now} />)}</ul>
      {tasks.length > limit ? <Button variant="ghost" size="sm" className="ms-6 pointer-coarse:min-h-9" onClick={() => setLimit(limit + TASKS_SHOWN)}>
        {t('inlineComment.actions.showMore')}
      </Button> : null}
    </> : null}
  </section>;
}

function Tasks({ tasks, status, select }: Omit<Rows, 'checks'>) {
  const { t } = useI18n();
  const now = useMinuteTickerNow(useLeadVisible());
  const { groups, checks } = React.useMemo(() => squadList(tasks), [tasks]);
  if (!tasks.length) return <p className="px-2 text-muted-foreground">{t('lead.squad.noTasks')}</p>;
  const past = (state: SquadRow['state']) => state === 'done' || state === 'cancelled';
  const live = groups.some(({ state }) => !past(state));
  return groups.map((group) => <Group key={group.state} group={group} folds={past(group.state) && (live || group.state === 'cancelled')}
    tasks={tasks} checks={checks} status={status} select={select} now={now} />);
}

function Queue({ props, pool, entry }: { props: Props; pool: Squad; entry: Entry }) {
  const { t } = useI18n();
  const { directory, queue: { data, failed, reload } } = props;
  const { poolId } = pool;
  const { view } = entry;
  const result = data?.result;
  const selected = entry.key && data?.tasks.find(task => task.key === entry.key);
  const select = (key: string, id = poolId) => props.navigate({ squads: true, entry: { poolId: storedPoolId(id), key, view: 'tasks' } },
    selected && data ? squadTaskTitle(selected, t) : squadTitle(pool, t));
  const read = <ReadState failed={failed} reload={reload} loading={!data} />;
  const conclusion = view === 'tasks' && result ? <section className="space-y-1 px-2 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
      <h4 className="typography-meta font-medium">{t('lead.squad.result')} · {t(`lead.squad.${result.conclusion === 'not met' ? 'unmet' : result.conclusion}`)}</h4>
      <p dir="auto">{result.summary}</p>
      {result.evidence.length ? <div className="text-muted-foreground">
        <h5 className="typography-meta">{t('lead.squad.evidence')}</h5>
        <ul className="list-disc ps-4">{result.evidence.map((line, index) => <li key={index} dir="auto">{line}</li>)}</ul>
      </div> : null}
      {result.remaining && <p dir="auto">{result.remaining}</p>}
      {result.decision && <p>{t('chat.leadDigest.track.needsLead')}: <bdi>{result.decision}</bdi></p>}
    </section> : null;
  if (entry.key) return <>
    {read}
    {selected && data ? <Detail key={selected.key} props={props} task={selected} request={data} select={select} />
      : data ? <ReadState failed reload={reload} loading={false} /> : null}
  </>;
  return <>
    <Summary pool={pool} props={props} />
    <SortableTabsStrip items={views.map((id) => ({ id, label: t(`lead.squad.${id}`) }))} activeId={view}
      onSelect={(id) => {
        const next = views.find((item) => item === id);
        if (next && next !== view) props.replace({ squads: true, entry: { poolId, view: next } });
      }}
      variant="active-pill" layoutMode="scrollable" intrinsicWidth pillSize="toolbar" className="mx-2 h-7 max-w-full flex-none self-start pointer-coarse:h-9" />
    {read}
    {conclusion}
    {!data ? null : view === 'tasks' ? <Tasks tasks={data.tasks} status={props.status} select={select} />
      : view === 'messages' ? <Messages request={data} directory={directory} tasks={data.tasks} />
      : <SquadChart tasks={data.tasks} view={view} select={select} status={props.status} />}
  </>;
}

export function LeadPool(props: Props) {
  const { t } = useI18n();
  const { entry } = props.page;
  const pool = props.pools.find(item => item.poolId === entry.poolId);
  return pool ? <Queue props={props} pool={pool} entry={entry} /> : <p>{t('lead.poolUnavailable')}</p>;
}
