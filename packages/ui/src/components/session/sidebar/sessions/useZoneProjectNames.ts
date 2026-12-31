import React from 'react';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { hasUnmatchedMachineProjects } from '../list/machineProjects';
import { useHiddenSidebarMachineIds } from '../list/sidebarMachineVisibility';
import { useMachinesAllowed } from '../list/useMachineProjects';

export const useZoneProjectNames = (): boolean => {
  const severalRegistered = useProjectsStore((state) => state.projects.length > 1);
  const onlyRegisteredPath = useProjectsStore((state) => (state.projects.length === 1 ? state.projects[0].path : null));
  const allowed = useMachinesAllowed();
  const machinesShown = useSessionDisplayStore((state) => state.showOtherMachines) && allowed;
  const hubRoots = React.useMemo(() => new Set([normalizePath(onlyRegisteredPath)].filter((root) => root !== null)), [onlyRegisteredPath]);
  const hiddenMachineIds = useHiddenSidebarMachineIds();
  const severalWithMachines = useNodesStore((state) => (
    !severalRegistered && machinesShown && hasUnmatchedMachineProjects(state.nodes, hubRoots, onlyRegisteredPath === null ? 2 : 1, hiddenMachineIds)
  ));
  return severalRegistered || severalWithMachines;
};
