import React from 'react';

import { ensureReceivedPagesFeed } from '@/components/chat/sharePages/received/receivedPagesStore';
import { ensureSentPagesFeed } from '@/components/chat/sharePages/sentPagesStore';
import { phoneAccountsOn } from '@/lib/account/phoneAccountSwitch';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';

export function useSharedPagesFeeds(): void {
  const enterpriseMode = useEnterpriseMode();
  React.useEffect(() => {
    ensureReceivedPagesFeed(enterpriseMode);
    ensureSentPagesFeed(enterpriseMode);
    if (phoneAccountsOn()) void import('@/lib/account/phonePagesNative').then(({ syncPhonePages }) => syncPhonePages()).catch(() => undefined);
  }, [enterpriseMode]);
}
