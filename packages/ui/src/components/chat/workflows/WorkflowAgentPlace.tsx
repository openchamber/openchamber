import { machinePlaceLabel } from '@/components/chat/machinePlaceLabel';
import { useI18n } from '@/lib/i18n';
import type { WorkflowAgent } from '@/lib/workflows/model';

export function WorkflowAgentPlace({ agent }: { agent: WorkflowAgent }) {
  const { t } = useI18n();
  if (!agent.machine && !agent.sessionId) return null;
  const place = machinePlaceLabel(t, agent.machine?.name, agent.chosenByAuto);
  if (!place) return null;
  return <span className="max-w-[min(12rem,35%)] shrink-0 truncate typography-micro text-muted-foreground" title={place}>{place}</span>;
}
