import { useVSCodeTrustReview } from '@/hooks/useVSCodeTrustReview';

export const VSCodeTrustReviewListener = (): null => {
  useVSCodeTrustReview();
  return null;
};
