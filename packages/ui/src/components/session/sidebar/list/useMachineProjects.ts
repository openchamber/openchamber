import React from 'react';
import { useHasPairedMachines } from '@/hooks/useMachines';
import { isVSCodeRuntime } from '@/lib/desktop';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { machineGlyphs } from '@/lib/locations/machine-icons';
import { normalizePath } from '@/lib/pathNormalization';
import { updateDesktopSettings } from '@/lib/persistence';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { isSplitByComputer, useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { unmatchedMachineProjects, type MachineProjectEntry } from './machineProjects';
import { useHiddenSidebarMachineIds } from './sidebarMachineVisibility';

const NO_ROOTS: ReadonlySet<string> = new Set();

export const useMachinesAllowed = (): boolean => (
  useEnterprisePolicyStore((state) => state.status !== 'known' || state.remoteMachines) && !isVSCodeRuntime()
);

export const useMergedHubRoots = (registered: ReadonlyArray<{ path: string }>): ReadonlySet<string> => {
  const split = useSessionDisplayStore((state) => state.showOtherMachines && isSplitByComputer(state));
  const allowed = useMachinesAllowed();
  return React.useMemo(() => (split && allowed ? NO_ROOTS : new Set(registered.flatMap((project) => normalizePath(project.path) ?? []))), [allowed, registered, split]);
};

export const toggleSidebarMachines = async () => {
  const isCurrentRuntime = captureRuntimeInstance();
  const { showOtherMachines, setShowOtherMachines } = useSessionDisplayStore.getState();
  setShowOtherMachines(!showOtherMachines);
  const { ok } = await updateDesktopSettings({ sidebarShowOtherMachines: !showOtherMachines });
  if (!ok && isCurrentRuntime() && useSessionDisplayStore.getState().showOtherMachines !== showOtherMachines) {
    setShowOtherMachines(showOtherMachines);
  }
};

export const useMachineProjects = (registered: ReadonlyArray<{ path: string }>) => {
  const split = useSessionDisplayStore(isSplitByComputer);
  const hubRoots = useMergedHubRoots(registered);
  const allowed = useMachinesAllowed();
  const showOtherMachines = useSessionDisplayStore((state) => state.showOtherMachines);
  const hiddenMachineIds = useHiddenSidebarMachineIds();
  const machineProjects = useNodesStore((state) => (allowed && showOtherMachines ? JSON.stringify(unmatchedMachineProjects(state.nodes, hubRoots, hiddenMachineIds)) : '[]'));
  return React.useMemo(() => {
    const entries: MachineProjectEntry[] = JSON.parse(machineProjects);
    return entries.map(({ icon, color, machineIcon, ...entry }) => ({ ...entry, normalizedPath: entry.path, ...(split ? { icon, color } : { icon: machineGlyphs[machineIcon ?? 'server'] }) }));
  }, [machineProjects, split]);
};

export const useMobileSidebarProjects = (registered: ReadonlyArray<{ path: string }>) => {
  const machineProjects = useMachineProjects(registered);
  const hasMachines = useHasPairedMachines();
  return { hasProjects: registered.length > 0 || machineProjects.length > 0, hasMachines };
};

export const useOwnWorktreesByProject = () => {
  const published = useSessionUIStore((state) => state.availableWorktreesByProject);
  return React.useMemo(() => new Map([...published].filter(([path]) => nodeIdOfLocation(path) === null)), [published]);
};
