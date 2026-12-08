import { createContext, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { locationOf } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { captureDraftGuard } from './draft-guard';

export type SettingsTargetArea = 'opencode' | 'library';
type Choice = { runtime: string; machine: string | null; directory: string | null };
const useChoice = create<Partial<Record<SettingsTargetArea, Choice>>>(() => ({}));
export const SettingsTargetSelection = createContext<((area: SettingsTargetArea, machine: string | null, directory: string | null) => void) | null>(null);
export const SettingsTargetAreaContext = createContext<SettingsTargetArea>('opencode');

export function settingsTargetArea(group: string | undefined): SettingsTargetArea | null {
  if (group === 'opencode') return 'opencode';
  if (group === 'content') return 'library';
  return null;
}

export function selectSettingsTarget(area: SettingsTargetArea, machine: string | null, directory: string | null) {
  useChoice.setState({ [area]: { runtime: getRuntimeKey(), machine, directory } });
}

export function captureSettingsTarget(area: SettingsTargetArea) {
  const current = () => useChoice.getState()[area] ?? null;
  return captureDraftGuard(current(), current).draftActive;
}

function resolveTarget(saved: Choice | undefined, runtime: string, nodes: ReturnType<typeof useNodesStore.getState>, projects: ReturnType<typeof useProjectsStore.getState>['projects'], scope: 'checkout' | 'machine' = 'checkout') {
  const choice = saved?.runtime === runtime ? saved : null;
  const machine = choice?.machine ?? null;
  const node = machine ? nodes.nodes.get(machine) : undefined;
  const directories = machine
    ? nodes.reportedCheckouts.get(machine) ?? []
    : projects.map((project) => project.path).filter((path) => locationOf(path).kind === 'local');
  const directory = scope === 'machine' ? null : choice?.directory ?? null;
  const available = (!machine || (node?.reach === 'online' && (!directory || node.projectsKnown !== false)))
    && (!directory || directories.includes(directory));
  return { machine, directory, directories, available, routeDirectory: directory ?? (machine ? `/nodes/${machine}@settings` : null) };
}

export function useSettingsTarget(area: SettingsTargetArea, scope: 'checkout' | 'machine' = 'checkout') {
  const choice = useChoice((state) => state[area]);
  const nodes = useNodesStore();
  const projects = useProjectsStore((state) => state.projects);
  const runtime = useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  return resolveTarget(choice, runtime, nodes, projects, scope);
}

export function settingsTarget(area: SettingsTargetArea) {
  return resolveTarget(useChoice.getState()[area], getRuntimeKey(), useNodesStore.getState(), useProjectsStore.getState().projects);
}

export function captureSettingsDirectory(area: SettingsTargetArea, directory: string | null, runtimeActive = captureRuntimeInstance()) {
  return () => {
    const target = settingsTarget(area);
    if (!runtimeActive() || !target.available || target.routeDirectory !== directory) throw new Error('The selected checkout is unavailable.');
    return directory;
  };
}
