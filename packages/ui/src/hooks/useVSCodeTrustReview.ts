import React from 'react';

import { subscribeVSCodeTrustReview } from '@/apps/vscodeTrustReview';
import { useResumeOpenCodeFolder } from '@/components/projects/useOpenCodeTrustPause';

export const useVSCodeTrustReview = (): void => {
  const resumeFolder = useResumeOpenCodeFolder();
  React.useEffect(() => subscribeVSCodeTrustReview((directory) => void resumeFolder(directory)), [resumeFolder]);
};
