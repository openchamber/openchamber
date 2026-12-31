import React from 'react';
import { useI18n } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import { getLeadDigest, getLeadMarkAt, getLeadSummary } from '@/lib/sessionLead';
import { useLeadDraft } from '@/hooks/useLeadOverview';
import { usePublishLeadRead } from '@/hooks/useLeadReader';
import { useLeadDate } from '../column/useLeadDate';
import { useOverview } from '../column/useOverview';
import { getLastSessionRecap } from '@/lib/sessionAssistMetadata';
import { useUIStore } from '@/stores/useUIStore';
import { useSession, useSyncRuntime } from '@/sync/sync-context';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { withGlobalRecord } from '@/sync/session-records';
import type { Session } from '@/lib/opencode/model';
import { WorkStatusCollapsibleSection } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';

type RecapRead = {
  scope: string;
  summaryRef: ReturnType<typeof useOverview>['summaryRef'];
  text?: string;
  at?: number | null;
};

function LeadRecapReader({ lead, directory, scope, visible, empty, publish }: {
  lead: Session; directory: string; scope: string; visible: boolean; empty: boolean; publish: (value: RecapRead) => void;
}) {
  const expanded = useUIStore(state => state.workStatusExpandedSections.recap ?? true);
  const { runtimeKey } = useSyncRuntime();
  const { current } = useLeadDraft(`${runtimeKey}\n${lead.id}`, undefined);
  const { data, summaryRef } = useOverview({
    sessionId: lead.id, directory, recapVisible: visible && expanded, emptyRecap: empty,
    digestAt: getLeadDigest(lead)?.updatedAt, sent: current.sentAnswers.size + current.sentSuggestions.size,
  });
  const read = React.useMemo(() => ({ scope, summaryRef, text: data?.summary.trim(), at: data?.summaryAt }),
    [scope, summaryRef, data?.summary, data?.summaryAt]);
  usePublishLeadRead(true, publish, read);
  return null;
}

function RecapDate({ at }: { at: number }) {
  const date = useLeadDate();
  return <time className="block truncate" dateTime={new Date(at).toISOString()}><span key={at}>{date(at)}</span></time>;
}

export function WorkStatusRecapSection({ sessionId, directory, visible = true }: { sessionId: string | null; directory: string | null; visible?: boolean }) {
  const { t } = useI18n();
  const session = useSession(sessionId ?? '', directory ?? undefined);
  const enabled = useUIStore(state => state.sessionRecapEnabled);
  const { runtimeKey, childStores } = useSyncRuntime();
  const location = directory || session?.directory;
  const listed = useGlobalSessionsStore(() => sessionId && location && !session && childStores.getChild(location)?.getState().sessionDeletedRevision?.[sessionId] === undefined
    ? withGlobalRecord(sessionId, session, location) : undefined);
  const candidate = session ?? listed;
  const mark = enabled && !isVSCodeRuntime() ? getLeadMarkAt(candidate) : null;
  const lead = mark != null ? candidate : undefined;
  const saved = getLeadSummary(lead);
  const scope = lead && location ? JSON.stringify([runtimeKey, location, lead.id, mark]) : null;
  const [read, publish] = React.useState<RecapRead>();
  const active = read?.scope === scope ? read : undefined;
  const summary = active?.text && active.at != null && mark != null && active.at >= mark && active.at > (saved?.at ?? -1) ? active : saved;
  const recap = lead ? summary?.text : enabled && sessionId ? getLastSessionRecap(session) : '';
  useReportWorkStatusPresence('recap', Boolean(recap));
  return <>
    {lead && location && scope ? <LeadRecapReader key={scope} lead={lead} directory={location} scope={scope} visible={visible} empty={!summary} publish={publish} /> : null}
    {recap ? <WorkStatusCollapsibleSection id="recap" title={t('chat.recap.label')} defaultExpanded
      summary={summary?.at != null ? <RecapDate at={summary.at} /> : null}>
      <p ref={active?.summaryRef} dir="auto" className="px-1.5 py-1 text-[0.8125rem] leading-5 text-muted-foreground [overflow-wrap:anywhere]">
        {recap.replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1')}
      </p>
    </WorkStatusCollapsibleSection> : null}
  </>;
}
