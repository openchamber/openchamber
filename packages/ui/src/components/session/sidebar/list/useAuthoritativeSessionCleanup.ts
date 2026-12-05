import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { reconcileExternallyDeletedSession } from '@/sync/session-actions';
import { getIndexedParentId } from '@/sync/session-children-window';
import { areChildSessionsWindowed } from '@/stores/childSessionsWindow';
import { spaceIdOfLocation } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import {
  buildAuthoritativeSessionIdentityMap,
  findRemovedAuthoritativeSessions,
} from './authoritativeSessionCleanup';

export const useAuthoritativeSessionCleanup = (args: {
  enabled?: boolean;
  hasAuthoritativeGlobalSessions: boolean;
  sessions: Session[];
}): void => {
  const { enabled = true, hasAuthoritativeGlobalSessions, sessions } = args;
  const baselineRef = React.useRef<{
    runtimeKey: string;
    identities: ReturnType<typeof buildAuthoritativeSessionIdentityMap>;
  } | null>(null);

  React.useEffect(() => {
    if (!enabled || !hasAuthoritativeGlobalSessions) return;

    const runtimeKey = getRuntimeKey();
    const current = buildAuthoritativeSessionIdentityMap(sessions);
    const previous = baselineRef.current?.runtimeKey === runtimeKey
      ? baselineRef.current.identities
      : null;

    const spaces = useSpacesStore.getState().spaces;
    for (const identity of findRemovedAuthoritativeSessions(previous, current)) {
      const spaceId = spaceIdOfLocation(identity.directory);
      const space = spaceId === null ? null : spaces.get(spaceId);
      if (space && space.state !== 'complete') continue;
      if (areChildSessionsWindowed() && traitsOf(identity.directory).windowedChildren && getIndexedParentId(identity.sessionId) !== null) continue;
      reconcileExternallyDeletedSession({ runtimeKey, ...identity });
    }
    baselineRef.current = { runtimeKey, identities: current };
  }, [enabled, hasAuthoritativeGlobalSessions, sessions]);
};
