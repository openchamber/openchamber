import * as React from 'react';

import { getDesktopServerServiceStatus, type DesktopServerServiceStatus } from '@/lib/desktopServerService';

export const useDesktopServerService = (enabled: boolean) => {
  const [status, setStatus] = React.useState<DesktopServerServiceStatus | null>(null);
  const [loaded, setLoaded] = React.useState(false);

  const refresh = React.useCallback(async () => {
    setStatus(await getDesktopServerServiceStatus());
    setLoaded(true);
  }, []);

  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void getDesktopServerServiceStatus().then((next) => {
      if (cancelled) return;
      setStatus(next);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { status, loaded, refresh };
};
