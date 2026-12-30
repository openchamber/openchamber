import React, { memo } from 'react';

import { Icon } from '@/components/icon/Icon';
import { ActivityItem } from './composer/ui/SessionActivity';
import type { IconName } from '@/components/icon/icons';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { selectAutoReviewRun, useAutoReviewStore, type AutoReviewRun } from '@/stores/useAutoReviewStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatSessionSelection } from './chatColumnSession';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

type SettledStatus = Exclude<AutoReviewRun['status'], 'running'>;

const RESULT = {
  clean: { icon: 'checkbox-circle', className: 'text-status-success', labelKey: 'chat.autoReview.result.clean' },
  disputed: { icon: 'error-warning', className: 'text-status-warning', labelKey: 'chat.autoReview.result.disputed' },
  limit: { icon: 'error-warning', className: 'text-status-warning', labelKey: 'chat.autoReview.result.limit' },
  failed: { icon: 'close-circle', className: 'text-status-error', labelKey: 'chat.autoReview.result.failed' },
  stopped: { icon: 'stop', className: 'text-muted-foreground', labelKey: 'chat.autoReview.result.stopped' },
} satisfies Record<SettledStatus, { icon: IconName; className: string; labelKey: I18nKey }>;

export const AutoReviewStrip = memo(() => {
  const { t } = useI18n();
  const { sessionId: currentSessionId, directory: currentDirectory } = useChatSessionSelection();
  const run = useAutoReviewStore(React.useMemo(
    () => selectAutoReviewRun(currentSessionId, currentDirectory),
    [currentSessionId, currentDirectory],
  ));
  const removeRun = useAutoReviewStore((state) => state.removeRun);
  const openContextPanelTab = useUIStore((state) => state.openContextPanelTab);
  const [unfoldedRun, setUnfoldedRun] = React.useState<string | null>(null);
  const disputeId = React.useId();

  if (!currentSessionId || !run) {
    return null;
  }

  const handleOpenReviewSession = () => {
    const label = t('chat.autoReview.reviewSessionLabel');
    openContextPanelTab(run.directory, {
      mode: 'chat',
      dedupeKey: `session:${run.reviewSessionID}`,
      label,
      sessionTitleFallback: label,
      readOnly: true,
    });
  };

  const handleRemove = () => {
    void removeRun(run.originalSessionID, run.directory).catch((error) => {
      console.warn('[auto-review] failed to stop or dismiss the review', error);
      toast.error(t('chat.autoReview.toast.removeFailed'));
    });
  };

  const openButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleOpenReviewSession}
          onMouseDown={(event) => event.preventDefault()}
          className="typography-meta shrink-0"
        >
          {t('chat.autoReview.actions.open')}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.reviewOpen')}</TooltipContent>
    </Tooltip>
  );

  if (run.status === 'running') {
    const statusLabel = run.step === 'review'
      ? t('chat.autoReview.status.waitingForReviewer')
      : t('chat.autoReview.status.waitingForImplementer');
    return (
      <ActivityItem kind="review" icon="loader-4" label={statusLabel} title={t('chat.autoReview.title')} color="var(--status-info)" quick={openButton}>
      <div role="status" className="flex oc-composer-row min-w-0 items-center gap-2 border-b border-edge ps-3 pe-1.5">
        <Spinner className="size-3.5 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate typography-meta text-foreground">
          {t('chat.autoReview.title')}
          <span className="text-muted-foreground"> · {statusLabel}</span>
        </span>
        <div className="flex shrink-0 items-center gap-2">
          {openButton}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleRemove}
                onMouseDown={(event) => event.preventDefault()}
                className="typography-meta shrink-0"
              >
                {t('chat.autoReview.actions.stop')}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.reviewStop')}</TooltipContent>
          </Tooltip>
        </div>
      </div>
      </ActivityItem>
    );
  }

  const result = RESULT[run.status];
  const label = (
    <span className="min-w-0 flex-1 truncate text-start typography-meta text-foreground" title={run.error}>
      {t(result.labelKey)}
      {run.error ? <span className="text-muted-foreground"> · {run.error}</span> : null}
    </span>
  );
  const runId = `${run.originalSessionID}:${run.startedAt}`;
  const unfolded = Boolean(run.dispute) && unfoldedRun === runId;
  const attention = run.status === 'disputed' || run.status === 'limit' || run.status === 'failed';
  return (
    <ActivityItem kind="review" icon={result.icon} label={t(result.labelKey)} title={t('chat.autoReview.reviewSessionLabel')}
      attention={attention ? runId : undefined} quick={openButton}
      color={run.status === 'failed' ? 'var(--status-error)' : attention ? 'var(--status-warning)' : run.status === 'clean' ? 'var(--status-success)' : undefined}>
    <div role="status" className="border-b border-edge">
      <div className="flex oc-composer-row min-w-0 items-center gap-2 ps-3 pe-1.5">
        <Icon name={result.icon} className={`size-3.5 flex-shrink-0 ${result.className}`} aria-hidden="true" />
        {run.dispute ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setUnfoldedRun(unfolded ? null : runId)}
                onMouseDown={(event) => event.preventDefault()}
                aria-expanded={unfolded}
                aria-controls={unfolded ? disputeId : undefined}
                className="typography-meta min-w-0 flex-1 shrink justify-start gap-2 px-0 font-normal normal-case has-[>svg]:px-0"
              >
                {label}
                <Icon name={unfolded ? 'arrow-up-s' : 'arrow-down-s'} className="size-4 shrink-0" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{t(unfolded ? 'contextTooltips.chat.disputeHide' : 'contextTooltips.chat.disputeShow')}</TooltipContent>
          </Tooltip>
        ) : label}
        <div className="flex shrink-0 items-center gap-2">
          {openButton}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleRemove}
                onMouseDown={(event) => event.preventDefault()}
                className="typography-meta shrink-0"
              >
                {t('chat.autoReview.actions.dismiss')}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.reviewDismiss')}</TooltipContent>
          </Tooltip>
        </div>
      </div>
      {unfolded ? (
        <ScrollableOverlay id={disputeId} outerClassName="max-h-48" className="whitespace-pre-wrap break-words ps-8 pe-3 pb-2 typography-meta text-muted-foreground" disableHorizontal>
          {run.dispute}
        </ScrollableOverlay>
      ) : null}
    </div>
    </ActivityItem>
  );
});

AutoReviewStrip.displayName = 'AutoReviewStrip';
