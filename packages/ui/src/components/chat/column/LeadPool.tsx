import React from 'react';
import type { z } from 'zod';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { LeadDirection } from './useOverview';
import { queueSchema, taskSchema, usePoolDetails } from '@/hooks/usePoolDetails';

type Task = z.infer<typeof queueSchema>['tasks'][number];
type Props = {
  sessionId: string;
  directory: string;
  pool: LeadDirection['pools'][number];
  status: (state: string) => string;
  open: (sessionId: string, messageId?: string, machineId?: string) => void;
};
const groups = ['running', 'blocked', 'queued', 'done', 'cancelled'] as const;
const pageSize = 10;

function ReadState({ failed, reload, loading }: { failed: boolean; reload: () => void; loading: boolean }) {
  const { t } = useI18n();
  if (failed) return <div role="status" className="flex flex-wrap items-center gap-2 py-2 text-muted-foreground">
    {t('lead.poolUnavailable')}
    <Button variant="outline" size="sm" onClick={reload}>{t('contextPanel.preview.actions.retry')}</Button>
  </div>;
  return loading ? <Spinner className="my-2 size-4" /> : null;
}

function TaskDetails({ request, directory, task }: { request: z.infer<typeof queueSchema>; directory: string; task: Task }) {
  const { t } = useI18n();
  const detail = request.details;
  const supplied = detail?.key === task.key && detail.poolId === request.poolId && detail.sessionId === request.sessionId
    && detail.revision === request.revision ? detail : undefined;
  const { data, failed, reload } = usePoolDetails(request, directory, taskSchema, task.key, undefined, supplied);
  return <div className="space-y-2 px-2 pb-2.5 whitespace-pre-wrap">
    <ReadState failed={failed} reload={reload} loading={!data || data.revision < request.revision} />
    {data && data.revision >= request.revision ? <>
      <p dir="auto" className="oc-ui-start-align">{data.brief}</p>
      {data.acceptance ? <p dir="auto" className="oc-ui-start-align text-muted-foreground">{data.acceptance}</p> : null}
      {data.dependsOn.length ? <p><span className="text-muted-foreground">{t('lead.poolDependencies')} · </span><bdi>{data.dependsOn.join(', ')}</bdi></p> : null}
      {data.resources.length ? <p><span className="text-muted-foreground">{t('lead.poolResources')} · </span><bdi>{data.resources.join(', ')}</bdi></p> : null}
      {data.question ? <p dir="auto" className="oc-ui-start-align">{data.question}</p> : null}
      {data.answer ? <p dir="auto" className="oc-ui-start-align">{data.answer}</p> : null}
      {data.summary ? <div><h5 className="text-muted-foreground">{t('workflows.panel.view.result')}</h5><p dir="auto" className="oc-ui-start-align">{data.summary}</p></div> : null}
      {data.evidence?.length ? <div>
        <h5 className="text-muted-foreground">{t('lead.evidence')}</h5>
        <ul className="list-disc space-y-1 ps-4">{data.evidence.map((entry, index) => <li key={index}><bdi>{entry}</bdi></li>)}</ul>
      </div> : null}
    </> : null}
  </div>;
}

function Queue({ sessionId, directory, pool, status, open }: Props) {
  const { t } = useI18n();
  const [selected, select] = React.useState<string>();
  const [limits, setLimits] = React.useState<Partial<Record<Task['state'], number>>>({});
  const { data, failed, reload } = usePoolDetails({ sessionId, poolId: pool.poolId, revision: pool.revision }, directory, queueSchema, undefined, selected);
  return <div className="space-y-3 px-2 pb-2">
    <ReadState failed={failed} reload={reload} loading={!data || data.revision < pool.revision} />
    {data ? groups.map(state => {
      const tasks = data.tasks.filter(task => task.state === state);
      if (!tasks.length) return null;
      const limit = limits[state] ?? pageSize;
      return <section key={state}>
        <h4 className="flex items-center gap-1.5 px-2 pb-1 typography-micro text-muted-foreground">
          <span className={cn('size-1.5 rounded-full bg-muted-foreground', state === 'running' && 'bg-status-info',
            state === 'blocked' && 'bg-status-warning', state === 'done' && 'bg-status-success')} />
          {status(state)} · {tasks.length}
        </h4>
        {tasks.slice(0, limit).map(task => {
          const expanded = selected === task.key;
          const worker = task.sessionId;
          return <div key={task.key} className={cn('rounded-md', expanded && 'oc-tile-inset')}>
            <button type="button" aria-expanded={expanded} data-pool-task={task.key}
              className="block min-h-11 w-full rounded-md px-2 py-1.5 text-start hover:bg-interactive-hover/50"
              onClick={() => select(expanded ? undefined : task.key)}>
              <span className="flex items-center gap-2">
                <bdi className="min-w-0 flex-1 font-medium">{task.key}</bdi>
                <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className="size-3.5 shrink-0 text-muted-foreground" />
              </span>
              {!expanded ? <span dir="auto" className="oc-ui-start-align line-clamp-2">{task.brief}</span> : null}
              <span className="block typography-micro text-muted-foreground"><bdi>{task.role}</bdi>
                {task.model ? <> · <bdi>{task.model}</bdi></> : null}
                {task.machine ? <> · <bdi>{task.machine}</bdi></> : null}
              </span>
              {!expanded && task.question ? <span dir="auto" className="oc-ui-start-align line-clamp-2 text-muted-foreground">{task.question}</span> : null}
              {!expanded && task.waiting.length ? <span className="block text-muted-foreground">{t('lead.poolWaiting')} · <bdi>{task.waiting.join(', ')}</bdi></span> : null}
            </button>
            {expanded ? <>
              <TaskDetails request={data} directory={directory} task={task} />
              {worker ? <div className="px-2 pb-2">
                <Button size="sm" variant="outline" onClick={() => open(worker, undefined, task.machineId)}>
                  <Icon name="ai-agent" className="size-3.5" />{t('subagents.panel.openSession')}
                </Button>
              </div> : null}
            </> : null}
          </div>;
        })}
        {tasks.length > limit ? <Button size="sm" variant="ghost" onClick={() => setLimits(previous => ({ ...previous, [state]: limit + pageSize }))}>
          {t('inlineComment.actions.showMore')} · {tasks.length - limit}
        </Button> : null}
      </section>;
    }) : null}
  </div>;
}

export function LeadPool(props: Props) {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  const { pool, status } = props;
  return <section className="oc-tile rounded-[0.65rem]" data-lead-pool={pool.poolId}>
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      className="oc-tile-hover block w-full space-y-1.5 rounded-[0.65rem] px-4 py-3 text-start">
      <span className="flex items-center gap-2 typography-micro text-muted-foreground">
        {t('lead.pool')} · {status(pool.state)}
        <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className="ms-auto size-4 shrink-0" />
      </span>
      <span dir="auto" className={cn('oc-ui-start-align font-medium', expanded ? 'block' : 'line-clamp-2')}>{pool.goal}</span>
      <span role="progressbar" aria-label={pool.goal} aria-valuemax={pool.total || 1} aria-valuenow={pool.done} className="oc-tile-inset block h-1 overflow-hidden rounded-full">
        <span className="block h-full rounded-full bg-status-success" style={{ width: `${100 * pool.done / (pool.total || 1)}%` }} />
      </span>
      <span className="block text-muted-foreground tabular-nums">{t('subagents.panel.summary', { done: pool.done, total: pool.total })} · {t('chat.leadDigest.summary.working', { count: pool.running })} · {t('chat.goal.status.blocked')} {pool.blocked}</span>
    </button>
    {expanded ? <Queue {...props} /> : null}
  </section>;
}
