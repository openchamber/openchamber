import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { OverviewState } from './useOverview';
import { LeadDisclosure, LeadSection } from './LeadSection';

type Data = NonNullable<OverviewState['data']>;

export function LeadSources({ data, evidence, date, status, open, updates }: {
  updates: string[];
  data: Data; evidence: Data['evidence']; date: (at: number) => string; status: (state: string) => string;
  open: (id: string, messageId?: string, machineId?: string | null) => void;
}) {
  const { t } = useI18n();
  if (!evidence.length && !updates.length) return null;
  return (
    <section data-lead-sources="">
      <LeadSection kind="sources" count={evidence.length + updates.length}>
        {() => {
          const goals = new Map(data.pools.map((pool) => [pool.poolId, pool.goal]));
          return <>
        {updates.length ? <LeadDisclosure id="news" title={`${t('chat.leadDigest.news')} · ${updates.length}`}>
          {updates.map((item) => <SimpleMarkdownRenderer key={item} content={item} className="typography-meta [&_p]:my-1" enableFileReferences={false} />)}
        </LeadDisclosure> : null}
        {evidence.map((item) => {
          const { sessionId } = item;
          const source = t(item.source === 'session' ? 'lead.report' : item.source === 'quota' ? 'lead.quota' : 'lead.pool');
          const title = item.title || (item.poolId && goals.get(item.poolId));
          return (
            <LeadDisclosure key={item.id} id={`source:${item.id}`} title={<>{source}{title ? <> · <bdi>{title}</bdi></> : null}</>}
              detail={[item.machine, status(item.state), date(item.at)].filter(Boolean).join(' · ')}>
              <SimpleMarkdownRenderer content={item.text} className="typography-meta [&_p]:my-1" enableFileReferences={false} />
              {sessionId ? <Button size="xs" variant="outline" onClick={() => open(sessionId, undefined, item.machineId)}>
                {t('subagents.panel.openSession')}
              </Button> : null}
            </LeadDisclosure>
          );
        })}
          </>;
        }}
      </LeadSection>
    </section>
  );
}
