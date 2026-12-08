import { createContext, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { z } from 'zod';
import { locationOf } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useAgentsStore } from '@/stores/useAgentsStore';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { captureDraftGuard } from './draft-guard';

export type SettingsTargetArea = 'opencode' | 'library' | 'usage';
type Choice = { runtime: string; machine: string | null; directory: string | null };

const USAGE_TARGET_KEY = 'openchamber.settings.usageMachine.v1';
const usageChoiceSchema = z.object({ runtime: z.string(), machine: z.string().regex(/^[0-9a-f]{12}$/) });

const readUsageChoice = (): Choice | undefined => {
  try {
    const parsed = usageChoiceSchema.safeParse(JSON.parse(getSafeStorage().getItem(USAGE_TARGET_KEY) ?? 'null'));
    return parsed.success ? { ...parsed.data, directory: null } : undefined;
  } catch {
    return undefined;
  }
};

const writeUsageChoice = (choice: Choice) => {
  try {
    if (choice.machine) getSafeStorage().setItem(USAGE_TARGET_KEY, JSON.stringify({ runtime: choice.runtime, machine: choice.machine }));
    else getSafeStorage().removeItem(USAGE_TARGET_KEY);
  } catch {
    return;
  }
};

const useChoice = create<Partial<Record<SettingsTargetArea, Choice>>>(() => {
  const usage = readUsageChoice();
  return usage ? { usage } : {};
});
export const SettingsTargetSelection = createContext<((area: SettingsTargetArea, machine: string | null, directory: string | null) => void) | null>(null);
export const SettingsTargetAreaContext = createContext<SettingsTargetArea>('opencode');

export function settingsTargetArea(group: string | undefined): SettingsTargetArea | null {
  if (group === 'opencode') return 'opencode';
  if (group === 'content') return 'library';
  return null;
}

export function selectSettingsTarget(area: SettingsTargetArea, machine: string | null, directory: string | null) {
  const nodes = useNodesStore.getState();
  const unpaired = machine !== null && nodes.loaded && !nodes.nodes.has(machine);
  const choice = { runtime: getRuntimeKey(), machine: unpaired ? null : machine, directory: unpaired ? null : directory };
  const previous = useChoice.getState()[area];
  if (previous?.runtime === choice.runtime && previous.machine === choice.machine && previous.directory === choice.directory) return;
  if (area === 'library') {
    useSkillsStore.setState({ selectedSkillName: null, skillDraft: null });
  } else if (area === 'opencode') {
    useAgentsStore.setState({ selectedAgentName: null, agentDraft: null });
    useCommandsStore.setState({ selectedCommandName: null, commandDraft: null });
    useMcpConfigStore.setState({ selectedMcpName: null, mcpDraft: null });
  }
  useChoice.setState({ [area]: choice });
  if (area === 'usage') writeUsageChoice(choice);
}

function clearUnpairedTargets(nodes: ReturnType<typeof useNodesStore.getState>) {
  if (!nodes.loaded) return;
  const runtime = getRuntimeKey();
  for (const area of ['opencode', 'library', 'usage'] as const) {
    const choice = useChoice.getState()[area];
    if (choice?.runtime === runtime && choice.machine && !nodes.nodes.has(choice.machine)) {
      selectSettingsTarget(area, null, null);
    }
  }
}

clearUnpairedTargets(useNodesStore.getState());
useNodesStore.subscribe(clearUnpairedTargets);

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
  const pending = machine !== null && !node && !nodes.loaded;
  return { machine, directory, directories, available, pending, routeDirectory: directory ?? (machine ? `/nodes/${machine}@settings` : null) };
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
