import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { getChatsRoot, getChatsRootsVersion, isChatDirectoryPath, subscribeChatsRoot } from '@/lib/chatDirectories';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { memoizeSessionListProjection } from '@/stores/sessionListProjection';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { isSidebarMachineDirectoryShown, NO_HIDDEN_MACHINE_IDS, useHiddenSidebarMachineIds } from '@/components/session/sidebar/list/sidebarMachineVisibility';

import { normalizePath } from './mobilePaths';


export const getSessionDirectory = (session: Session): string => {
  const sessionWithDirectory = session as Session & {
    directory?: string | null;
    project?: { worktree?: string | null } | null;
  };
  return normalizePath(sessionWithDirectory.directory ?? sessionWithDirectory.project?.worktree ?? null);
};

const hasChats = memoizeSessionListProjection((sessions: Session[], showOtherMachines: boolean, hiddenMachineSignature: string, _root: string | null, _runtime: string, _rootsVersion: number) => {
  const hiddenMachineIds = hiddenMachineSignature ? new Set(hiddenMachineSignature.split(',')) : NO_HIDDEN_MACHINE_IDS;
  return sessions.some((session) => {
    const directory = getSessionDirectory(session);
    return isChatDirectoryPath(directory) && isSidebarMachineDirectoryShown(directory, showOtherMachines, hiddenMachineIds);
  });
});

export const useHasChats = (): boolean => {
  const showOtherMachines = useSessionDisplayStore((state) => state.showOtherMachines);
  const hiddenMachineIds = useHiddenSidebarMachineIds();
  const hiddenMachineSignature = React.useMemo(() => [...hiddenMachineIds].sort().join(','), [hiddenMachineIds]);
  const rootsVersion = React.useSyncExternalStore(subscribeChatsRoot, getChatsRootsVersion, getChatsRootsVersion);
  return useGlobalSessionsStore((state) => hasChats(state.activeSessions, showOtherMachines, hiddenMachineSignature, getChatsRoot(), getRuntimeKey(), rootsVersion));
};
