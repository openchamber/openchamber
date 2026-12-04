import React from 'react';

import { takePendingDesktopThemeInstalls } from '@/lib/desktopInstallLinks';
import { requestThemeInstall } from '@/lib/theme/themeInstallRequest';

const LINK_EVENT = 'openchamber:install-theme';

export const useThemeInstallLinks = (): void => {
  React.useEffect(() => {
    const onLink = (event: Event): void => {
      // SAFETY: the desktop shell sends this event with `{ url }`; the value is checked below.
      const { url } = (event as CustomEvent<{ url?: string }>).detail ?? {};
      if (typeof url === 'string' && url) requestThemeInstall(url);
    };
    window.addEventListener(LINK_EVENT, onLink);
    void takePendingDesktopThemeInstalls().then((urls) => urls.forEach(requestThemeInstall));
    return () => window.removeEventListener(LINK_EVENT, onLink);
  }, []);
};
