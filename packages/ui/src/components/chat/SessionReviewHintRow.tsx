import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ActivityItem } from './composer/ui/SessionActivity';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { isReviewSuggested } from '@/lib/sessionWorkMetadata';
import { useSession, useSessionStatus } from '@/sync/sync-context';
import { useUIStore } from '@/stores/useUIStore';
import { useWalkthroughStore } from '@/stores/useWalkthroughStore';

interface SessionReviewHintRowProps {
  sessionId: string | null;
  directory?: string;
  onAIReview: () => void;
}

export const SessionReviewHintRow: React.FC<SessionReviewHintRowProps> = React.memo(({ sessionId, directory, onAIReview }) => {
  const { t } = useI18n();
  const session = useSession(sessionId ?? '', directory);
  const status = useSessionStatus(sessionId ?? '', directory);
  const reviewOfferEnabled = useUIStore((state) => state.sessionReviewOfferEnabled);
  const sessionDoneHintEnabled = useUIStore((state) => state.sessionDoneHintEnabled);
  const openContextSurface = useUIStore((state) => state.openContextSurface);
  const requestWalkthroughTarget = useWalkthroughStore((state) => state.requestTarget);
  const isIdle = !status || status.type === 'idle';

  if (!sessionId || !directory || !reviewOfferEnabled || !isIdle || session?.time?.archived || !isReviewSuggested(session, sessionDoneHintEnabled)) return null;

  const handleWalkthrough = () => {
    requestWalkthroughTarget(directory, { source: { kind: 'working-tree', scope: 'all' } });
    openContextSurface(directory, 'walkthrough');
  };

  const actions = (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onAIReview}
            onMouseDown={(event) => event.preventDefault()}
            className="typography-meta shrink-0"
          >
            {t('chat.work.reviewHint.aiReview')}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.aiReview')}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleWalkthrough}
            onMouseDown={(event) => event.preventDefault()}
            className="typography-meta shrink-0"
          >
            {t('walkthrough.action.open')}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.walkthrough')}</TooltipContent>
      </Tooltip>
    </>
  );
  return (
    <ActivityItem kind="offer" icon="file-edit" label={t('chat.activity.review')} title={t('chat.work.reviewHint.text')} quick={actions}>
      <div className="flex oc-composer-row items-center gap-2 border-b border-edge ps-3 pe-1.5">
        <Icon name="file-edit" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate typography-meta text-muted-foreground">{t('chat.work.reviewHint.text')}</span>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </div>
    </ActivityItem>
  );
});

SessionReviewHintRow.displayName = 'SessionReviewHintRow';
