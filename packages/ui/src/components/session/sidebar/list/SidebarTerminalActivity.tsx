import React from 'react';
import { useOwnServerActionDiscovery } from '@/hooks/useOwnServerActionDiscovery';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { traitsOf } from '@/lib/locations/traits';
import { groupTerminalSessionsByDirectory } from '@/lib/projectActionTerminal';
import { observeTerminalSessions } from '@/lib/terminalSessionObserver';
import { isActiveProjectActionTab, useTerminalStore } from '@/stores/useTerminalStore';

const selectHasActiveProjectAction = (state: ReturnType<typeof useTerminalStore.getState>): boolean => {
  for (const directory of state.sessions.values()) {
    if (directory.tabs.some(isActiveProjectActionTab)) return true;
  }
  return false;
};

export const SidebarTerminalActivity = () => {
  const { terminal } = useRuntimeAPIs();
  const hasActiveProjectAction = useTerminalStore(selectHasActiveProjectAction);
  React.useEffect(() => {
    const apply = (result: Parameters<Parameters<typeof observeTerminalSessions>[3]>[0]) => {
      const store = useTerminalStore.getState();
      const byDirectory = groupTerminalSessionsByDirectory(result.sessions);
      const directories = new Set([...store.sessions.keys(), ...byDirectory.keys()]);
      for (const directory of directories) {
        if (traitsOf(directory).ownServer) continue;
        store.reconcileServerSessions(directory, byDirectory.get(directory) ?? [], {
          startedActionMutationRevisions: result.startedActionMutationRevisions,
        });
      }
    };
    const capture = () => new Map(useTerminalStore.getState().actionMutationRevisions);
    if (hasActiveProjectAction) return observeTerminalSessions(terminal, '', capture, apply);
    let stop = () => {};
    stop = observeTerminalSessions(terminal, '', capture, (result) => {
      apply(result);
      stop();
    });
    return () => stop();
  }, [terminal, hasActiveProjectAction]);
  useOwnServerActionDiscovery();
  return null;
};
