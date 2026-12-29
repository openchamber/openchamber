import React from 'react';
import { cn } from '@/lib/utils';

import { Icon } from '@/components/icon/Icon';
import { ChangeRequestReviewContext } from '@/components/review/useChangeRequestReview';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import {
  WalkthroughBanners,
  WalkthroughEmptyState,
  WalkthroughOptions,
  WalkthroughStepMenu,
} from '@/components/views/walkthrough/WalkthroughControls';
import { WalkthroughBlocker } from '@/components/views/walkthrough/WalkthroughBlocker';
import { WalkthroughStages } from '@/components/views/walkthrough/WalkthroughStages';
import { WalkthroughStream } from '@/components/views/walkthrough/WalkthroughStream';
import { ReadingMode, WalkthroughStory } from '@/components/views/walkthrough/WalkthroughStory';
import { WalkthroughToc } from '@/components/views/walkthrough/WalkthroughToc';
import { UnreviewedFilesToggle } from '@/components/views/UnreviewedFilesToggle';
import { useWalkthroughReview } from '@/components/views/walkthrough/useWalkthroughReview';
import { useWalkthroughPublish } from '@/components/views/walkthrough/useWalkthroughPublish';
import { useWalkthroughReviewedFiles } from '@/components/views/walkthrough/useWalkthroughReviewedFiles';
import { useI18n } from '@/lib/i18n';
import type { WalkthroughTarget } from '@/lib/walkthrough/types';
import { diffCommentOriginFromTarget } from '@/lib/diffCommentOrigin';
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS, MOBILE_HEADER_TWO_LINE_CLASS } from '@/components/ui/mobileHeader';

export const MobileWalkthroughScreen: React.FC<{
  reviewContext?: React.ContextType<typeof ChangeRequestReviewContext>;
  directory: string;
  target: WalkthroughTarget;
  subtitle: string;
  revision: string;
  visible: boolean;
  onBack: () => void;
  onChat?: () => void;
}> = ({ directory, target, subtitle, revision, visible, onBack, onChat, reviewContext = null }) => {
  const { t } = useI18n();
  const review = useWalkthroughReview({ directory, target, visible, needsSourceSelection: false, revision });
  const { view } = review;
  const publication = useWalkthroughPublish(directory, target, review);
  const walkthroughState = useWalkthroughReviewedFiles({
    directory,
    source: target.source,
    result: review.entry.result,
    view,
  });
  const commentOrigin = React.useMemo(() => diffCommentOriginFromTarget(target, directory), [directory, target]);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [unreviewedOnly, setUnreviewedOnly] = React.useState(false);
  const generatedAt = review.entry.result?.generatedAt ?? null;
  const [readingAt, setReadingAt] = React.useState<string | null>(null);
  const reading = !review.story && view !== null && readingAt !== null && readingAt === generatedAt;

  const openStop = (stopId: string) => {
    review.handleSelectStop(stopId);
    setReadingAt(generatedAt);
  };
  const goBack = () => {
    if (reading) setReadingAt(null);
    else onBack();
  };

  return (
    <ChangeRequestReviewContext.Provider value={reviewContext}>
    {publication.dialog}
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      <header className={cn(MOBILE_HEADER_CLASS, MOBILE_HEADER_TWO_LINE_CLASS, 'border-b border-edge text-foreground')}>
        <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('header.actions.backAria')} onClick={goBack}>
          <Icon name="arrow-left" className="size-5" />
        </button>
        <div className="min-w-0 flex-1 px-1">
          <h2 className={cn('truncate', MOBILE_HEADER_TITLE_CLASS)}>{t('contextPanel.mode.walkthrough')}</h2>
          <p className="truncate typography-meta text-muted-foreground">{subtitle}</p>
        </div>
        {view && !review.story && <UnreviewedFilesToggle compact enabled={unreviewedOnly} onChange={setUnreviewedOnly} />}
        {reading && view ? (
          <>
            <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('walkthrough.action.previous')} onClick={() => review.step(-1)}>
              <Icon name="arrow-right-s" className="size-5 rotate-180" />
            </button>
            <WalkthroughStepMenu review={review} view={view} size="mobile" />
            <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('walkthrough.action.next')} onClick={() => review.step(1)}>
              <Icon name="arrow-right-s" className="size-5" />
            </button>
          </>
        ) : view || review.blocked || review.showStages ? (
          <button
            type="button"
            className={MOBILE_HEADER_BUTTON_CLASS}
            aria-label={t('walkthrough.options.moreAria')}
            aria-haspopup="dialog"
            onClick={() => setOptionsOpen(true)}
          >
            <Icon name="more" className="size-5" />
          </button>
        ) : null}
      </header>

      <WalkthroughBanners review={review} view={view} />
      {view && !review.showStages && !review.blocked && (view.walkthrough.story
        ? <ReadingMode mobile story={review.story} selectStory={review.selectStory} />
        : <p className="typography-meta px-4 py-2 text-muted-foreground">{t('walkthrough.oldStory')}</p>)}

      <div className="flex min-h-0 flex-1 flex-col">
        {review.blocked ? (
          <WalkthroughBlocker
            reason={review.blocked.reason}
            model={review.blocked.model}
            directory={review.blocked.directory}
            requiredChars={review.blocked.requiredChars}
            availableChars={review.blocked.availableChars}
            onRetry={review.retry}
            onModelSaved={review.switchToSavedModel}
          />
        ) : review.showStages ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8">
            <WalkthroughStages progress={review.stageProgress} />
          </div>
        ) : view && review.story ? (
          <WalkthroughStory key={JSON.stringify([directory, target, generatedAt])} view={view} directory={directory}
            questions={review.questions} commentOrigin={commentOrigin} onChat={onChat} />
        ) : view && reading ? (
          <WalkthroughStream
            key={JSON.stringify([directory, target, generatedAt])}
            view={view}
            unreviewedOnly={unreviewedOnly}
            allFilesReviewed={walkthroughState.totalFileCount > 0 && walkthroughState.reviewedPaths.size === walkthroughState.totalFileCount}
            activeStopId={review.activeStopId}
            scrollToStopId={review.scrollToStopId}
            onActiveStopChange={review.handleActiveStopChange}
            onScrollHandled={review.clearScrollRequest}
            renderSideBySide={false}
            wrapLines
            commentOrigin={commentOrigin}
            commentDirectory={directory}
            reviewedPaths={walkthroughState.reviewedPaths}
            onToggleFileReviewed={walkthroughState.toggleFileReviewed}
            collapsedStopIds={walkthroughState.collapsedStopIds}
            onToggleStopCollapsed={walkthroughState.toggleStopCollapsed}
            onExpandStop={walkthroughState.expandStop}
          />
        ) : view ? (
          <WalkthroughToc
            view={view}
            activeStopId={review.activeStopId}
            visitedStopIds={review.visitedStopIds}
            reviewedPaths={walkthroughState.reviewedPaths}
            totalFileCount={walkthroughState.totalFileCount}
            onSelectStop={openStop}
          />
        ) : (
          <WalkthroughEmptyState review={review} size="mobile" />
        )}
      </div>

      <MobileOverlayPanel open={optionsOpen} onClose={() => setOptionsOpen(false)} title={t('walkthrough.options.title')}>
        <WalkthroughOptions
          review={review}
          onPublish={publication.open}
          hasView={view !== null}
          size="mobile"
          allStopsCollapsed={walkthroughState.allStopsCollapsed}
          onToggleAllStopsCollapsed={review.story ? undefined : walkthroughState.toggleAllStopsCollapsed}
          onActed={() => setOptionsOpen(false)}
        />
      </MobileOverlayPanel>
    </div>
    </ChangeRequestReviewContext.Provider>
  );
};
