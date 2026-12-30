import { useI18n } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import { getLeadDigest } from '@/lib/sessionLead';
import { useLeadView } from '@/hooks/useLeadView';
import { useLeadDraft } from '@/hooks/useLeadOverview';
import { useLeadDate } from '../column/useLeadDate';
import { useOverview } from '../column/useOverview';
import { SimpleMarkdownRenderer } from '../MarkdownRenderer';
import { getLastSessionRecap } from '@/lib/sessionAssistMetadata';
import { useUIStore } from '@/stores/useUIStore';
import { useSession } from '@/sync/sync-context';
import { WorkStatusCollapsibleSection } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';

function LeadRecap({ sessionId, directory, owner, digestAt, visible }: { sessionId: string; directory: string; owner: string; digestAt?: number; visible: boolean }) {
  const { t } = useI18n();
  const date = useLeadDate();
  const { current } = useLeadDraft(owner, undefined);
  const expanded = useUIStore(state => state.workStatusExpandedSections.recap ?? true);
  const { data, summaryRef, busy, failed } = useOverview({ sessionId, directory, recapVisible: visible && expanded, digestAt, sent: current.sentAnswers.size + current.sentSuggestions.size });
  const summary = data?.summary.trim();
  const at = data?.summaryAt;
  const present = Boolean(summary) || (!expanded && !data);
  const pending = visible && expanded && !failed && (!data || busy === 'refresh');
  useReportWorkStatusPresence('recap', present || pending);
  if (!present) return <span ref={summaryRef} aria-hidden className="absolute size-px pointer-events-none" />;
  return (
    <WorkStatusCollapsibleSection id="recap" title={t('chat.recap.label')} defaultExpanded
      summary={at ? <time className="tabular-nums" dateTime={new Date(at).toISOString()}>{date(at)}</time> : null}>
      <div ref={summaryRef} dir="auto" className="px-1.5 py-1 text-[0.8125rem] leading-5 text-muted-foreground [overflow-wrap:anywhere]">
        {data?.summaryOutdated ? <div className="typography-micro">{t('walkthrough.stop.staleShort')}</div> : null}
        {summary ? <SimpleMarkdownRenderer content={summary} fallbackContent={summary} enableFileReferences={false} className="[&_p]:my-0" /> : null}
      </div>
    </WorkStatusCollapsibleSection>
  );
}

export function WorkStatusRecapSection({ sessionId, directory, visible = true }: { sessionId: string | null; directory: string | null; visible?: boolean }) {
  const enabled = useUIStore((state) => state.sessionRecapEnabled);
  const { key } = useLeadView(sessionId, directory ?? undefined);
  const session = useSession(sessionId ?? '', directory ?? undefined);
  if (!enabled || !sessionId) return null;
  if (key && !isVSCodeRuntime()) {
    const location = directory ?? session?.directory;
    return location ? <LeadRecap key={`${key}\n${location}`} sessionId={sessionId} directory={location} owner={key} visible={visible} digestAt={getLeadDigest(session)?.updatedAt} /> : null;
  }
  return <TurnRecap recap={getLastSessionRecap(session)} />;
}

function TurnRecap({ recap }: { recap: string }) {
  const { t } = useI18n();
  useReportWorkStatusPresence('recap', Boolean(recap));
  if (!recap) return null;
  return (
    <WorkStatusCollapsibleSection id="recap" title={t('chat.recap.label')} defaultExpanded>
      <p dir="auto" className="px-1.5 py-1 text-[0.8125rem] leading-5 text-muted-foreground [overflow-wrap:anywhere]">
        {recap.replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1')}
      </p>
    </WorkStatusCollapsibleSection>
  );
}
