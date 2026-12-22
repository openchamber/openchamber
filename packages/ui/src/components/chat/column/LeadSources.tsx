import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { OverviewState } from './useOverview';
import { LeadDisclosure, LeadSection } from './LeadSection';

type Data = NonNullable<OverviewState['data']>;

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
        {updates.length ? <LeadDisclosure id="news" title={`${t('chat.leadDigest.news')} · ${updates.length}`}>
          {updates.map((item) => <SimpleMarkdownRenderer key={item} content={item} className="typography-meta [&_p]:my-1" enableFileReferences={false} />)}
        </LeadDisclosure> : null}
        {evidence.map((item) => {
          const { sessionId } = item;
          const session = sessionId ? sessions.get(sessionId) : undefined;
          const source = t(item.source === 'session' ? 'lead.report' : item.source === 'quota' ? 'lead.quota' : 'lead.pool');
          const title = item.title || session?.title || (item.poolId && goals.get(item.poolId));
          return (
            <LeadDisclosure key={item.id} id={`source:${item.id}`} title={<>{source}{title ? <> · <bdi>{title}</bdi></> : null}</>}
              detail={[item.machine, status(item.state), date(item.at)].filter(Boolean).join(' · ')}>
              <SimpleMarkdownRenderer content={item.text} className="typography-meta [&_p]:my-1" enableFileReferences={false} />
              {sessionId ? <Button size="xs" variant="outline" onClick={() => open(sessionId, undefined, item.machineId ?? session?.machineId)}>
                {t('subagents.panel.openSession')}
              </Button> : null}
            </LeadDisclosure>
          );
        })}
          </>;
        }}
      </LeadSection> : null}
    </section>
  );
}
