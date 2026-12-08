import type { ViewedNodePlan } from '@/lib/viewedNodePlan';
import { useI18n } from '@/lib/i18n';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

export function NodePlanView({ plan }: { plan: ViewedNodePlan }) {
  const { t } = useI18n();
  return <ScrollableOverlay className="h-full">
    <pre className="whitespace-pre-wrap break-words p-4 typography-markdown">{plan.raw ?? t('planView.error.loadFailed')}</pre>
  </ScrollableOverlay>;
}
