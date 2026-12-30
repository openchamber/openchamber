import React from 'react';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { openSharedPageTab, parseSharedPageTarget, sharedPageTabLabel, sharedPageTarget, type SharedPageRoute } from '@/components/chat/sharePages/pageRoute';

export function useSharedPageTabTitle(route: SharedPageRoute | null, title: string | null) {
  const mobile = useMobileAppActions();
  const target = route ? sharedPageTarget(route) : null;
  React.useEffect(() => {
    if (mobile || !title || !target) return;
    const tabRoute = parseSharedPageTarget(target);
    const label = sharedPageTabLabel(tabRoute);
    if (label === null || label === title) return;
    openSharedPageTab(tabRoute, title, false);
  }, [mobile, target, title]);
}
