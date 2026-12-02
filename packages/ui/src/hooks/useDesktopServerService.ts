import * as React from 'react';

import { getDesktopServerServiceStatus, type DesktopServerServiceStatus } from '@/lib/desktopServerService';

export const useDesktopServerService = (enabled: boolean) => {
  const [status, setStatus] = React.useState<DesktopServerServiceStatus | null>(null);

  const refresh = React.useCallback(async () => {
    setStatus(await getDesktopServerServiceStatus());
  }, []);

  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void getDesktopServerServiceStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { status, refresh };
};
