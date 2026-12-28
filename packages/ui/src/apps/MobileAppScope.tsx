import React from 'react';

import { TrackerItemRequests } from '@/components/sourceBoard/trackerItemRequest';
import { useAndroidBrowserViewportHeight } from '@/hooks/useAndroidBrowserViewportHeight';

import { DedicatedMobileAppProvider, type MobileAppActions } from './mobileAppContext';

export type { MobileAppActions };

export const MobileAppScope: React.FC<{ actions: MobileAppActions; children: React.ReactNode }> = ({ actions, children }) => {
  useAndroidBrowserViewportHeight();
  return (
    <DedicatedMobileAppProvider actions={actions}>
      <TrackerItemRequests />
      {children}
    </DedicatedMobileAppProvider>
  );
};
