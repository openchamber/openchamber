import type { WalkthroughView } from '@/lib/walkthrough/model';

export interface WalkthroughReviewView extends WalkthroughView {
  isFullyOutdated?: boolean;
}

export const withFullyOutdated = (
  view: WalkthroughView | null,
  readinessReason: string | undefined,
): WalkthroughReviewView | null => {
  if (!view || readinessReason !== 'empty-diff' || view.stops.length === 0) return view;
  return view.stops.every((stop) => stop.isStale && stop.hunks.length === 0)
    ? { ...view, isFullyOutdated: true }
    : view;
};
