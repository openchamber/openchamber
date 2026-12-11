import React from 'react';
import { isVSCodeRuntime } from '@/lib/desktop';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { unmatchedMachineProjects, type MachineProjectEntry } from './machineProjects';

export const useMachineProjects = (registered: ReadonlyArray<{ path: string }>) => {
  const hubRoots = React.useMemo(() => new Set(registered.flatMap((project) => normalizePath(project.path) ?? [])), [registered]);
  const allowed = useEnterprisePolicyStore((state) => state.status !== 'known' || state.remoteMachines) && !isVSCodeRuntime();
  const machineProjects = useNodesStore((state) => (!allowed ? '[]' : JSON.stringify(unmatchedMachineProjects(state.nodes, hubRoots))));
  return React.useMemo(() => {
    const entries: MachineProjectEntry[] = JSON.parse(machineProjects);
    return entries.map((entry) => ({ ...entry, normalizedPath: entry.path, icon: 'server' }));
  }, [machineProjects]);
};

export const useHasSidebarProjects = (registered: ReadonlyArray<{ path: string }>) => {
  const machineProjects = useMachineProjects(registered);
  return registered.length > 0 || machineProjects.length > 0;
};

export const useOwnWorktreesByProject = () => {
  const published = useSessionUIStore((state) => state.availableWorktreesByProject);
  return React.useMemo(() => new Map([...published].filter(([path]) => nodeIdOfLocation(path) === null)), [published]);
};
