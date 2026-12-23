import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { getChatsRoot, getChatsRootsVersion, isChatDirectoryPath, subscribeChatsRoot } from '@/lib/chatDirectories';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { memoizeSessionListProjection } from '@/stores/sessionListProjection';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

import { normalizePath } from './mobilePaths';


export const getSessionDirectory = (session: Session): string => {
  const sessionWithDirectory = session as Session & {
    directory?: string | null;
    project?: { worktree?: string | null } | null;
  };
  return normalizePath(sessionWithDirectory.directory ?? sessionWithDirectory.project?.worktree ?? null);
};

const hasChats = memoizeSessionListProjection((sessions: Session[], showOtherMachines: boolean, _root: string | null, _runtime: string, _rootsVersion: number) =>
  sessions.some((session) => {
    const directory = getSessionDirectory(session);
    return isChatDirectoryPath(directory) && (showOtherMachines || nodeIdOfLocation(directory) === null);
  }));

export const useHasChats = (): boolean => {
  const showOtherMachines = useSessionDisplayStore((state) => state.showOtherMachines);
  const rootsVersion = React.useSyncExternalStore(subscribeChatsRoot, getChatsRootsVersion, getChatsRootsVersion);
  return useGlobalSessionsStore((state) => hasChats(state.activeSessions, showOtherMachines, getChatsRoot(), getRuntimeKey(), rootsVersion));
};
