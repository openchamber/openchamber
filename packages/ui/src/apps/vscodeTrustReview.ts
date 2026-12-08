import { z } from 'zod';

import { normalizePath } from '@/lib/pathNormalization';

export const vscodeTrustReviewSchema = z.object({ directory: z.string().trim().min(1) });

type TrustReviewer = (directory: string) => void;

let reviewer: TrustReviewer | null = null;
let waitingDirectory: string | null = null;

export const requestVSCodeTrustReview = (review: z.infer<typeof vscodeTrustReviewSchema>): void => {
  const directory = normalizePath(review.directory);
  if (!directory) return;
  if (reviewer) {
    reviewer(directory);
    return;
  }
  waitingDirectory = directory;
};

export const subscribeVSCodeTrustReview = (next: TrustReviewer): (() => void) => {
  reviewer = next;
  if (waitingDirectory) {
    const directory = waitingDirectory;
    waitingDirectory = null;
    next(directory);
  }
  return () => {
    if (reviewer === next) reviewer = null;
  };
};
