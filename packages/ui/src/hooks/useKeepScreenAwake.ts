import { registerPlugin } from '@capacitor/core';
import React from 'react';

import { spaceIdOfLocation } from '@/lib/locations/location';
import { canKeepScreenAwake, getClientPlatform } from '@/lib/platform';
import { holdScreenWakeLock } from '@/lib/screenWakeLock';
import { useSpaceDirectoryStopped, useSpacesStore } from '@/lib/spaces/spaces-store';
import { useUIStore } from '@/stores/useUIStore';
import { hasActiveSubagent, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useSessionUIStore } from '@/sync/session-ui-store';

interface KeepAwakePlugin {
  setEnabled(options: { enabled: boolean }): Promise<void>;
}

const KeepAwake = registerPlugin<KeepAwakePlugin>('KeepAwake');

const setIdleTimerDisabled = (enabled: boolean): void => {
  void KeepAwake.setEnabled({ enabled }).catch(() => undefined);
};

export const useKeepScreenAwake = (connected: boolean): void => {
  const mode = useUIStore((state) => state.mobileKeepScreenAwake);
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const working = useGlobalSessionStatusStore((state) => (
    sessionId !== null && (state.activeSessionIds.has(sessionId) || hasActiveSubagent(sessionId, state.activeSessionIds))
  ));
  const directory = useSessionUIStore((state) => state.currentSessionDirectory);
  const spaceId = spaceIdOfLocation(directory);
  const spaceDown = useSpacesStore((state) => spaceId !== null && state.spaces.get(spaceId)?.state === 'stale');
  const spaceStopped = useSpaceDirectoryStopped(directory);
  const wanted = mode === 'always' || (mode === 'working' && working && connected && !spaceDown && !spaceStopped);

  React.useEffect(() => {
    if (!canKeepScreenAwake()) return;
    if (getClientPlatform() === 'ios') {
      setIdleTimerDisabled(wanted);
      return wanted ? () => setIdleTimerDisabled(false) : undefined;
    }
    return wanted ? holdScreenWakeLock() : undefined;
  }, [wanted]);
};
