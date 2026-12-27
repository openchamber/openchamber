import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { messagesSchema, queueSchema, taskSchema, usePoolDetails, type PoolRequest, type SquadRow } from '@/hooks/usePoolDetails';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { SquadChart } from './SquadChart';
import { SquadTask } from './SquadTask';
import { squadOutcome, squadTaskTitle, squadTitle, storedPoolId, type Squad } from './squadLabels';
import { useLeadDate } from './useLeadDate';
import { LeadDisclosure } from './LeadSection';
import { LeadPageValues } from '@/hooks/useLeadPages';

type View = 'tasks' | 'graph' | 'time' | 'messages';
type Entry = { poolId: string; view: View; key?: string };
export type SquadPage = { squads: true; entry: Entry };
type Props = {
  pools: Squad[]; page: SquadPage; navigate: (page: SquadPage, from?: string) => void;
  sessionId: string; directory: string; status: (state: string) => string;
  open: (sessionId: string, messageId?: string, machineId?: string) => void;
};
const groups = ['running', 'blocked', 'queued', 'done', 'cancelled'] as const;
const row = 'block min-h-11 w-full rounded-lg px-2 py-2 text-start hover:bg-interactive-hover focus-visible:bg-interactive-hover';

function ReadState({ failed, reload, loading }: { failed: boolean; reload: () => void; loading: boolean }) {
  const { t } = useI18n();
  if (failed) return <div role="status" className="flex flex-wrap items-center gap-2 py-2 text-muted-foreground">
    {t('lead.poolUnavailable')}
    <Button variant="outline" size="sm" onClick={reload}>{t('contextPanel.preview.actions.retry')}</Button>
  </div>;
  return loading ? <Spinner className="my-2 size-4" /> : null;
}

function Summary({ pool, props }: { pool: Squad; props: Props }) {
  const { t } = useI18n();
  const date = useLeadDate();
  const title = squadTitle(pool, props.pools, t);
  const outcome = squadOutcome(pool.outcome, t);
  const state = pool.state !== 'done' && (!pool.running || pool.state !== 'running') ? props.status(pool.state) : '';
  return <>
    <bdi className="oc-ui-start-align block typography-ui-label font-medium">{title}</bdi>
    {pool.summary && pool.summary !== title ? <span dir="auto" className="oc-ui-start-align block">{pool.summary}</span> : null}
    <span className="mt-1 flex flex-wrap items-center gap-x-2 typography-micro tabular-nums text-muted-foreground">
      {outcome && !(pool.outcome === 'blocked' && pool.blocked) ? <span className={cn(pool.outcome === 'fail' && 'text-status-error',
        pool.outcome === 'pass' && 'text-status-success', pool.outcome === 'partial' && 'text-foreground')}>{outcome}</span> : null}
      {pool.closedAt !== undefined ? <span>{t('references.picker.state.closed')} · {date(pool.closedAt)}</span>
        : state ? <span>{state}</span> : null}
      <span>{t('lead.squad.progress', { done: pool.done, total: pool.total })}</span>
      {pool.running ? <span className="text-status-info">{t('chat.leadDigest.summary.working', { count: pool.running })}</span> : null}
      {pool.blocked ? <span className="text-status-warning">{t('chat.goal.status.blocked')} {pool.blocked}</span> : null}
    </span>
    {pool.goal !== title ? <LeadDisclosure id="goal" title={t('lead.squad.goal')}>
      <p dir="auto" className="oc-ui-start-align whitespace-pre-wrap">{pool.goal}</p>
    </LeadDisclosure> : null}
  </>;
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
  const names = new Map(tasks.map(task => [task.key, squadTaskTitle(task, tasks, t)]));
  return <>
    <ReadState failed={failed} reload={reload} loading={!data} />
    {data?.messages.length === 0 && !failed ? <p className="text-muted-foreground">{t('lead.squad.noMessages')}</p> : null}
    {data?.messages.map(message => {
      const to = message.to.task ?? message.to.agent ?? message.to.role ?? message.to.group;
      const targets = to ? [to] : message.to.tasks?.length ? message.to.tasks : message.recipients;
      return <TeamMessage key={message.id} from={names.get(message.from) ?? message.from}
        to={targets.map(key => names.get(key) ?? key).join(', ')} at={message.at} text={message.text} />;
    })}
  </>;
});

type QueueData = ReturnType<typeof queueSchema.parse>;
type Select = (key: string, poolId?: string) => void;
function Detail({ request, props, task, select }: { request: QueueData; props: Props; task: SquadRow; select: Select }) {
  const { t } = useI18n();
  const detail = request.details;
  const supplied = detail?.key === task.key && detail.poolId === request.poolId && detail.sessionId === request.sessionId
    && detail.revision === request.revision ? detail : undefined;
  const { data, failed, reload } = usePoolDetails(request, props.directory, taskSchema, task.key, undefined, supplied);
  return <>
    <header className="space-y-1">
      <h3 dir="auto" className="oc-ui-start-align typography-ui-label font-medium">{squadTaskTitle(task, request.tasks, t)}</h3>
      <div className="flex flex-wrap gap-x-2 typography-micro text-muted-foreground">
        <span>{props.status(task.state)}</span>
        {task.outcome && task.outcome !== task.state ? <span className={cn('text-foreground',
          task.outcome === 'fail' && 'text-status-error', task.outcome === 'pass' && 'text-status-success')}>{squadOutcome(task.outcome, t)}</span> : null}
        {task.accepted ? <span>{t('lead.squad.accepted')}</span> : null}
        {task.escalated ? <span className="text-status-warning">{t('chat.leadDigest.track.needsLead')}</span> : null}
      </div>
    </header>
    <ReadState failed={failed} reload={reload} loading={!data || data.revision < request.revision} />
    {data && data.revision >= request.revision ? <SquadTask task={task} details={data} tasks={request.tasks} pools={props.pools}
      directory={props.directory} open={props.open} select={select} /> : null}
  </>;
}

function Tasks({ tasks, status, select }: { tasks: SquadRow[]; status: Props['status']; select: Select }) {
  const { t } = useI18n();
  const values = React.useContext(LeadPageValues);
  const [limits, setLimits] = React.useState(() => new Map(groups.map(state => [state, values?.get(state) ?? 20])));
  const names = new Map(tasks.map(task => [task.key, squadTaskTitle(task, tasks, t)]));
  if (!tasks.length) return <p className="text-muted-foreground">{t('lead.squad.noTasks')}</p>;
  return groups.map(state => {
    const group = tasks.filter(task => task.state === state);
    const limit = limits.get(state) ?? 20;
    if (!group.length) return null;
    return <section key={state}>
      <h4 className="flex items-center gap-1.5 px-2 pb-1 typography-micro text-muted-foreground">
        <span className={cn('size-1.5 rounded-full bg-muted-foreground', state === 'running' && 'bg-status-info', state === 'blocked' && 'bg-status-warning')} />
        {status(state)} · {group.length}
      </h4>
      {group.slice(0, limit).map(task => {
        const note = task.question || task.summary || task.reason;
        const waiting = task.waiting.map(key => names.get(key)).filter(Boolean);
        const outcome = squadOutcome(task.outcome, t);
        return <button type="button" key={task.key} className={row} data-pool-task={task.key} onClick={() => select(task.key)}>
          <span className="flex items-center gap-1.5">
            <bdi className="oc-ui-start-align min-w-0 flex-1 font-medium">{names.get(task.key)}</bdi>
            {task.escalated ? <span className="max-w-[45%] typography-micro text-status-warning">{t('chat.leadDigest.track.needsLead')}</span>
              : task.reworks && task.state !== 'done' ? <span className="typography-micro text-muted-foreground">{t('lead.squad.returned')}</span> : null}
            <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground" />
          </span>
          <span className="line-clamp-2 text-muted-foreground">
            {outcome && task.outcome !== state ? <span className={cn(task.outcome === 'fail' && 'text-status-error',
              task.outcome === 'pass' && 'text-status-success')}>{outcome}{note ? ' · ' : ''}</span> : null}
            {note ? <bdi>{note}</bdi> : null}
          </span>
          {waiting.length ? <span className="line-clamp-2 text-muted-foreground">{t('lead.poolWaiting')} · <bdi>{waiting.join(', ')}</bdi></span> : null}
        </button>;
      })}
      {group.length > limit ? <Button variant="ghost" size="sm" onClick={() => {
        values?.set(state, limit + 20);
        setLimits(new Map(limits).set(state, limit + 20));
      }}>
        {t('inlineComment.actions.showMore')}
      </Button> : null}
    </section>;
  });
}

function Queue({ props, pool, entry }: { props: Props; pool: Squad; entry: Entry }) {
  const { t } = useI18n();
  const { sessionId, directory } = props;
  const { data, failed, reload } = usePoolDetails({ sessionId, poolId: pool.poolId, revision: pool.revision }, directory, queueSchema, undefined, entry.key);
  const selected = entry.key && data?.tasks.find(task => task.key === entry.key);
  const push = (next: Entry) => props.navigate({ squads: true, entry: next },
    selected && data ? squadTaskTitle(selected, data.tasks, t)
      : entry.view === 'tasks' ? squadTitle(pool, props.pools, t) : t(`lead.squad.${entry.view}`));
  const select = (key: string, id = pool.poolId) => push({ poolId: storedPoolId(id), key, view: 'tasks' });
  return <>
    <ReadState failed={failed} reload={reload} loading={!data} />
    {entry.key ? selected && data ? <Detail key={selected.key} props={props} task={selected} request={data} select={select} />
      : data ? <ReadState failed reload={reload} loading={false} /> : null
      : entry.view === 'tasks' ? <>
        <section className="px-2"><Summary pool={pool} props={props} /></section>
        <div className="flex flex-wrap gap-1">
          {(['graph', 'time', 'messages'] as const).map(view => <Button key={view} variant="ghost" size="sm" data-squad-view={view}
            className="pointer-coarse:min-h-9" onClick={() => push({ poolId: pool.poolId, view })}>{t(`lead.squad.${view}`)}</Button>)}
        </div>
        {data ? <Tasks tasks={data.tasks} status={props.status} select={select} /> : null}
      </> : data ? <>
        {entry.view !== 'graph' ? <h3 className="typography-ui-label font-medium">{t(`lead.squad.${entry.view}`)}</h3> : null}
        {entry.view === 'messages' ? <Messages request={data} directory={directory} tasks={data.tasks} />
          : <SquadChart tasks={data.tasks} view={entry.view} select={select} status={props.status} />}
      </> : null}
  </>;
}

export function LeadPool(props: Props) {
  const { t } = useI18n();
  const { entry } = props.page;
  const pool = props.pools.find(item => item.poolId === entry.poolId);
  return pool ? <Queue props={props} pool={pool} entry={entry} /> : <p>{t('lead.poolUnavailable')}</p>;
}
