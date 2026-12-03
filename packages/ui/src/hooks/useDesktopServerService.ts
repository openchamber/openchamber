import * as React from 'react';

import { getDesktopServerServiceStatus, type DesktopServerServiceStatus } from '@/lib/desktopServerService';
import { everyDelay } from '@/lib/timing/everyDelay';

const RECHECK_WHILE_DOWN_MS = 3_000;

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
    const read = () => void getDesktopServerServiceStatus().then((next) => {
      if (cancelled) return;
      setStatus(next);
      setLoaded(true);
    });
    read();
    window.addEventListener('focus', read);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', read);
    };
  }, [enabled]);

  const down = enabled && loaded && status !== null && !status.running;
  React.useEffect(() => (down ? everyDelay(RECHECK_WHILE_DOWN_MS, () => void refresh()) : undefined), [down, refresh]);

  return { status, loaded, refresh };
};
