import React from 'react';

import { useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';
import { refreshRecentGlobalSessions } from '@/stores/useGlobalSessionsStore';
import { useSessionMultiSelectStore } from '@/stores/useSessionMultiSelectStore';

export function useClearHiddenMachineSelections(hidingMachines: boolean, visibleSessions: ReadonlyMap<string, unknown>) {
  React.useLayoutEffect(() => {
    if (!hidingMachines) return;
    const selection = useSessionMultiSelectStore.getState();
    if (!selection.selectedIds.size) return;
    selection.removeMany([...selection.selectedIds].filter((id) => !visibleSessions.has(id)));
  }, [hidingMachines, visibleSessions]);
}

export function useLoadMachineMarks(enabled: boolean) {
  const loaded = useNodesStore((state) => state.loaded);
  React.useEffect(() => {
    if (enabled && !loaded) void refreshRecentGlobalSessions();
  }, [enabled, loaded]);
}

export const useMachines = (): NodeMark[] => {
  const nodes = useNodesStore((state) => state.nodes);
  return React.useMemo(() => Array.from(nodes.values()).sort((left, right) => left.name.localeCompare(right.name)), [nodes]);
};

export const useHasPairedMachines = () => useNodesStore((state) => state.nodes.size > 0);
