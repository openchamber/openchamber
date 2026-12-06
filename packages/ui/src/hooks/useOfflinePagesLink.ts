import React from 'react';

import { openPagesWhileOffline } from '@/apps/deepLinkNavigation';
import { phoneAccountsOn } from '@/lib/account/phoneAccountSwitch';

export const useOfflinePagesLink = (open: () => void): void => {
  React.useEffect(() => (phoneAccountsOn() ? openPagesWhileOffline(open) : undefined), [open]);
};
