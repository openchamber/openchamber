import React from 'react';
import { isVSCodeRuntime } from '@/lib/desktop';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { isSplitByComputer, useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { unmatchedMachineProjects, type MachineProjectEntry } from './machineProjects';

const NO_ROOTS: ReadonlySet<string> = new Set();

export const useMachinesAllowed = (): boolean => (
  useEnterprisePolicyStore((state) => state.status !== 'known' || state.remoteMachines) && !isVSCodeRuntime()
);

export const useMergedHubRoots = (registered: ReadonlyArray<{ path: string }>): ReadonlySet<string> => {
  const split = useSessionDisplayStore(isSplitByComputer);
  const allowed = useMachinesAllowed();
  return React.useMemo(() => (split && allowed ? NO_ROOTS : new Set(registered.flatMap((project) => normalizePath(project.path) ?? []))), [allowed, registered, split]);
};

export const useMachineProjects = (registered: ReadonlyArray<{ path: string }>) => {
  const split = useSessionDisplayStore(isSplitByComputer);
  const hubRoots = useMergedHubRoots(registered);
  const allowed = useMachinesAllowed();
  const machineProjects = useNodesStore((state) => (!allowed ? '[]' : JSON.stringify(unmatchedMachineProjects(state.nodes, hubRoots))));
  return React.useMemo(() => {
    const entries: MachineProjectEntry[] = JSON.parse(machineProjects);
    return entries.map(({ icon, color, ...entry }) => ({ ...entry, normalizedPath: entry.path, ...(split ? { icon, color } : { icon: 'server' }) }));
  }, [machineProjects, split]);
};

export const useHasSidebarProjects = (registered: ReadonlyArray<{ path: string }>) => {
  const machineProjects = useMachineProjects(registered);
  return registered.length > 0 || machineProjects.length > 0;
};

export const useOwnWorktreesByProject = () => {
  const published = useSessionUIStore((state) => state.availableWorktreesByProject);
  return React.useMemo(() => new Map([...published].filter(([path]) => nodeIdOfLocation(path) === null)), [published]);
};
