import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Banner } from '@/components/ui/banner';
import type { GitMergeInProgress, GitRebaseInProgress } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { ButtonTooltip } from '@/components/ui/action-toolbar';

interface InProgressOperationBannerProps {
  mergeInProgress: GitMergeInProgress | null | undefined;
  rebaseInProgress: GitRebaseInProgress | null | undefined;
  onContinue: () => Promise<void>;
  onAbort: () => Promise<void>;
  onResolveWithAI?: () => void;
  conflictCount?: number;
  isLoading?: boolean;
}

export const InProgressOperationBanner: React.FC<InProgressOperationBannerProps> = ({
  mergeInProgress,
  rebaseInProgress,
  onContinue,
  onAbort,
  onResolveWithAI,
  conflictCount = 0,
  isLoading = false,
}) => {
  const { t } = useI18n();
  const [processingAction, setProcessingAction] = React.useState<'continue' | 'abort' | null>(null);

  const hasMergeInProgress = mergeInProgress && mergeInProgress.head;
  const hasRebaseInProgress = rebaseInProgress && (rebaseInProgress.headName || rebaseInProgress.onto);
  const operation = hasMergeInProgress ? 'merge' : hasRebaseInProgress ? 'rebase' : null;

  if (!operation) {
    return null;
  }

  const handleContinue = async () => {
    setProcessingAction('continue');
    try {
      await onContinue();
    } finally {
      setProcessingAction(null);
    }
  };

  const handleAbort = async () => {
    setProcessingAction('abort');
    try {
      await onAbort();
    } finally {
      setProcessingAction(null);
    }
  };

  const isProcessing = processingAction !== null;
  const hasUnresolvedConflicts = conflictCount > 0;

  const operationLabel = operation === 'merge' ? t('gitView.operation.merge') : t('gitView.operation.rebase');

  let description = '';
  if (mergeInProgress) {
    description = mergeInProgress.message
      ? t('gitView.operation.mergingMessage', { message: mergeInProgress.message })
      : t('gitView.operation.mergeInProgressWithHead', { head: mergeInProgress.head });
  } else if (rebaseInProgress) {
    description = rebaseInProgress.headName
      ? t('gitView.operation.rebasingOnto', { headName: rebaseInProgress.headName, onto: rebaseInProgress.onto || '' })
      : t('gitView.operation.rebaseInProgress');
  }

  const title = !hasUnresolvedConflicts
    ? t('gitView.operation.inProgressTitle', { operation: operationLabel })
    : conflictCount === 1
      ? t('gitView.operation.inProgressTitleOneConflict', { operation: operationLabel, count: conflictCount })
      : t('gitView.operation.inProgressTitleManyConflicts', { operation: operationLabel, count: conflictCount });

  const hint = hasUnresolvedConflicts
    ? t('gitView.operation.resolveConflictsHint')
    : t('gitView.operation.readyToContinueHint');

  return (
    <Banner
      tone="warning"
      title={title}
      className="mx-4 mt-3 shrink-0"
      action={(
        <>
          <ButtonTooltip sideOffset={8} label={t('contextTooltips.git.abortOperation')}>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleAbort}
              disabled={isProcessing || isLoading}
              aria-busy={processingAction === 'abort'}
            >
              <ButtonFeedback state={processingAction === 'abort' ? 'pending' : null}>
                {t('gitView.operation.abort')}
              </ButtonFeedback>
            </Button>
          </ButtonTooltip>

          {hasUnresolvedConflicts
            ? onResolveWithAI && (
              <ButtonTooltip sideOffset={8} label={t('contextTooltips.git.resolveWithAgent')}>
                <Button size="sm" onClick={onResolveWithAI} disabled={isProcessing || isLoading}>
                  {t('gitView.operation.resolveWithAi')}
                </Button>
              </ButtonTooltip>
            )
            : (
              <ButtonTooltip sideOffset={8} label={t('contextTooltips.git.continueOperation')}>
                <Button
                  size="sm"
                  onClick={handleContinue}
                  disabled={isProcessing || isLoading}
                  aria-busy={processingAction === 'continue'}
                >
                  <ButtonFeedback state={processingAction === 'continue' ? 'pending' : null}>
                    {t('gitView.operation.continue')}
                  </ButtonFeedback>
                </Button>
              </ButtonTooltip>
            )}
        </>
      )}
    >
      {description ? <p>{description}</p> : null}
      <p>{hint}</p>
    </Banner>
  );
};
