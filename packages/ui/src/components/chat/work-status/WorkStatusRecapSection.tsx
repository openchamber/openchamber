import { useI18n } from '@/lib/i18n';
import { getLastSessionRecap } from '@/lib/sessionAssistMetadata';
import { useUIStore } from '@/stores/useUIStore';
import { useSession } from '@/sync/sync-context';
import { WorkStatusCollapsibleSection } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';

export function WorkStatusRecapSection({ sessionId, directory }: { sessionId: string | null; directory: string | null }) {
  const { t } = useI18n();
  const session = useSession(sessionId ?? '', directory ?? undefined);
  const enabled = useUIStore((state) => state.sessionRecapEnabled);
  const recap = enabled && sessionId ? getLastSessionRecap(session) : '';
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
