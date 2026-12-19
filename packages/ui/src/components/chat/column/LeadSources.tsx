import React from 'react';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { OverviewState } from './useOverview';
import { LeadSection } from './LeadSection';

type Data = NonNullable<OverviewState['data']>;

function Disclosure({ title, detail, children }: {
  title: React.ReactNode; detail?: React.ReactNode; children: React.ReactNode;
}) {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex min-h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-1 py-1 text-start hover:bg-interactive-hover/50 hover:text-foreground pointer-coarse:min-h-11 typography-meta text-foreground/80">
        <Icon name="arrow-right-s" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90 rtl:-rotate-90')} />
        <span className="min-w-0 flex-1">
          {title}
          {detail ? <span className="block typography-micro text-muted-foreground">{detail}</span> : null}
        </span>
      </button>
      {expanded ? <div className="oc-tile mb-1.5 ms-5 space-y-2 rounded-lg px-3 py-2.5">{children}</div> : null}
    </div>
  );
}

export function LeadSources({ data, evidence, date, status, open, goal, updates }: {
  updates: string[];
  goal: string | null;
  data: Data; evidence: Data['evidence']; date: (at: number) => string; status: (state: string) => string;
  open: (id: string, messageId?: string, machineId?: string | null) => void;
}) {
  const { t } = useI18n();
  if (!evidence.length && !goal && !updates.length) return null;
  return (
    <section data-lead-sources="">
      {goal ? <LeadSection kind="goal">
        {() => <p dir="auto" className="ms-2 px-3 py-1 typography-meta oc-ui-start-align">{goal}</p>}
      </LeadSection> : null}
      {evidence.length || updates.length ? <LeadSection kind="sources" count={evidence.length + updates.length}>
        {() => {
          const sessions = new Map<string, { title: string | null; machineId?: string | null }>();
          for (const direction of data.directions ?? []) {
            for (const agent of direction.sessions) if (!sessions.has(agent.sessionId)) sessions.set(agent.sessionId, agent);
          }
          const goals = new Map(data.pools.map((pool) => [pool.poolId, pool.goal]));
          return <>
        {updates.length ? <Disclosure title={t('chat.leadDigest.news')}>
          {updates.map((item) => <SimpleMarkdownRenderer key={item} content={item} className="typography-meta [&_p]:my-1" enableFileReferences={false} />)}
        </Disclosure> : null}
        {evidence.map((item) => {
          const { sessionId } = item;
          const session = sessionId ? sessions.get(sessionId) : undefined;
          const source = t(item.source === 'session' ? 'lead.report' : item.source === 'quota' ? 'lead.quota' : 'lead.pool');
          const title = item.title || session?.title || (item.poolId && goals.get(item.poolId));
          return (
            <Disclosure key={item.id} title={<>{source}{title ? <> · <bdi>{title}</bdi></> : null}</>}
              detail={[item.machine, status(item.state), date(item.at)].filter(Boolean).join(' · ')}>
              <SimpleMarkdownRenderer content={item.text} className="typography-meta [&_p]:my-1" enableFileReferences={false} />
              {sessionId ? <Button size="xs" variant="outline" onClick={() => open(sessionId, undefined, item.machineId ?? session?.machineId)}>
                {t('subagents.panel.openSession')}
              </Button> : null}
            </Disclosure>
          );
        })}
          </>;
        }}
      </LeadSection> : null}
    </section>
  );
}
