import React from 'react';

import { routeAccountLinksToWelcome } from '@/apps/deepLinkNavigation';

export const useWelcomeAccountLinks = (enabled: boolean, section: React.RefObject<HTMLElement | null>): void => {
  React.useEffect(() => {
    if (!enabled) return undefined;
    return routeAccountLinksToWelcome(() => section.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }));
  }, [enabled, section]);
};
