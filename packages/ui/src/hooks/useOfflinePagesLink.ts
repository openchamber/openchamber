import React from 'react';

import { openPagesWhileOffline } from '@/apps/deepLinkNavigation';

export const useOfflinePagesLink = (open: () => void): void => {
  React.useEffect(() => openPagesWhileOffline(open), [open]);
};
