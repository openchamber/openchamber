import React from 'react';

import { ensureReceivedPagesFeed } from '@/components/chat/sharePages/received/receivedPagesStore';
import { ensureWaitingAnswersFeed } from '@/components/chat/sharePages/waitingAnswersStore';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';

export function useSharedPagesFeeds(): void {
  const enterpriseMode = useEnterpriseMode();
  React.useEffect(() => {
    ensureReceivedPagesFeed(enterpriseMode);
    ensureWaitingAnswersFeed(enterpriseMode);
  }, [enterpriseMode]);
}
