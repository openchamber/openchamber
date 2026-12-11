import React from 'react';

import type { TrackerAPI, TrackerAuthStatus, TrackerProviderId } from '@/lib/api/types';
import { isDesktopShell } from '@/lib/desktop';
import { everyDelay } from '@/lib/timing/everyDelay';
import { openExternalUrl } from '@/lib/url';
import { useTrackerAuthStore } from '@/stores/useTrackerAuthStore';

const WATCH_MS = 3 * 60_000;
const POLL_MS = 1_500;

type Outcome = 'connected' | 'expired' | 'failed';

const accountIds = (status: TrackerAuthStatus | null) => new Set(
  (status?.connected ? status.accounts ?? (status.account ? [status.account] : []) : []).map(({ id }) => id),
);

export const useTrackerSignIn = () => {
  const run = React.useRef(0);
  const cancel = React.useRef<(() => void) | null>(null);

  const stop = React.useCallback(() => {
    run.current += 1;
    cancel.current?.();
    cancel.current = null;
  }, []);

  React.useEffect(() => stop, [stop]);

  const start = React.useCallback((trackers: TrackerAPI, provider: TrackerProviderId, onEnd: (outcome: Outcome) => void) => {
    stop();
    const current = run.current;
    const live = () => current === run.current;
    const end = (outcome: Outcome) => {
      if (!live()) return;
      stop();
      onEnd(outcome);
    };
    const refresh = () => useTrackerAuthStore.getState().refreshStatus(trackers, provider, { force: true });
    void (async () => {
      try {
        const previous = accountIds(await refresh());
        const { authorizationUrl } = await trackers.authStart(provider, isDesktopShell() ? 'desktop' : 'web');
        if (!live()) return;
        void openExternalUrl(authorizationUrl, { system: true });
        const deadline = Date.now() + WATCH_MS;
        let checking = false;
        cancel.current = everyDelay(POLL_MS, () => {
          if (checking) return;
          if (Date.now() > deadline) {
            end('expired');
            return;
          }
          checking = true;
          void refresh().then((status) => {
            checking = false;
            if ([...accountIds(status)].some((id) => !previous.has(id))) end('connected');
          });
        });
      } catch {
        end('failed');
      }
    })();
  }, [stop]);

  return { start, stop };
};
