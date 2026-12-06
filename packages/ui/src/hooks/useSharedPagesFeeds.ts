import React from 'react';

import { ensureReceivedPagesFeed } from '@/components/chat/sharePages/received/receivedPagesStore';
import { ensureWaitingAnswersFeed } from '@/components/chat/sharePages/waitingAnswersStore';
import { isCapacitorApp } from '@/lib/platform';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';

export function useSharedPagesFeeds(): void {
  const enterpriseMode = useEnterpriseMode();
  React.useEffect(() => {
    ensureReceivedPagesFeed(enterpriseMode);
    ensureWaitingAnswersFeed(enterpriseMode);
    if (isCapacitorApp()) void import('@/lib/account/phonePagesNative').then(({ syncPhonePages }) => syncPhonePages()).catch(() => undefined);
  }, [enterpriseMode]);
}
