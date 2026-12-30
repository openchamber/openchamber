import { useState, type ComponentProps } from 'react';
import { isVSCodeRuntime } from '@/lib/desktop';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { publicationScope } from '@/lib/walkthrough/publication';
import type { WalkthroughTarget } from '@/lib/walkthrough/types';
import { PublishDialog } from './WalkthroughPublish';
import type { WalkthroughReview } from './useWalkthroughReview';

export function useWalkthroughPublish(directory: string, target: WalkthroughTarget, review: WalkthroughReview) {
  const [snapshot, setSnapshot] = useState<ComponentProps<typeof PublishDialog>['snapshot'] | null>(null);
  const available = !isVSCodeRuntime() && review.view && !review.blocked && !review.showStages && review.entry.result;
  const open = available ? () => setSnapshot({
    result: available, outdated: Boolean(review.view?.isFullyOutdated), scope: publicationScope(directory, target), current: captureRuntimeInstance(),
  }) : undefined;
  return {
    open,
    dialog: snapshot && <PublishDialog snapshot={snapshot} close={() => setSnapshot(null)} />,
  };
}
