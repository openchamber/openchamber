import { createContext, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { z } from 'zod';
import { locationOf } from '@/lib/locations/location';
import { machineProjectOfSession, useNodesStore } from '@/lib/locations/nodes-store';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useAgentsStore } from '@/stores/useAgentsStore';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { resolveSettingsDirectory } from '@/hooks/useSettingsDirectory';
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
  const guard = captureDraftGuard(current(), current);
  const route = settingsTarget(area).routeDirectory;
  return () => guard.draftActive() && settingsTarget(area).routeDirectory === route;
}

const NO_SESSION_EVIDENCE = [] as const;

function resolveTarget(
  saved: Choice | undefined,
  runtime: string,
  nodes: ReturnType<typeof useNodesStore.getState>,
  { projects, activeProjectId }: Pick<ReturnType<typeof useProjectsStore.getState>, 'projects' | 'activeProjectId'>,
  settingsProjectPath: string | null,
  sessionDirectory: string | null,
  area: SettingsTargetArea,
  scope: 'checkout' | 'machine' = 'checkout',
) {
  const choice = saved?.runtime === runtime ? saved : null;
  const sessionLocation = locationOf(sessionDirectory);
  const machine = choice ? choice.machine : area !== 'usage' && sessionLocation.kind === 'node' ? sessionLocation.nodeId : null;
  const node = machine ? nodes.nodes.get(machine) : undefined;
  const localProjects = projects.filter((project) => locationOf(project.path).kind === 'local');
  const directories = machine
    ? nodes.reportedCheckouts.get(machine) ?? []
    : localProjects.map((project) => project.path);
  const directory = scope === 'machine' || area === 'usage' ? null
    : choice ? choice.directory
      : machine ? machineProjectOfSession(node ?? null, { directory: sessionDirectory }, NO_SESSION_EVIDENCE)?.directory ?? null
        : resolveSettingsDirectory(settingsProjectPath, localProjects, activeProjectId);
  const available = (!machine || (node?.reach === 'online' && (!directory || node.projectsKnown !== false)))
    && (!directory || directories.includes(directory));
  const pending = machine !== null && !node && !nodes.loaded;
  return { machine, directory, directories, available, pending, routeDirectory: directory ?? (machine ? `/nodes/${machine}@settings` : null) };
}

export function useSettingsTarget(area: SettingsTargetArea, scope: 'checkout' | 'machine' = 'checkout') {
  const choice = useChoice((state) => state[area]);
  const nodes = useNodesStore();
  const projects = useProjectsStore((state) => state.projects);
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const settingsProjectPath = useUIStore((state) => state.settingsProjectPath);
  const sessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const runtime = useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  return resolveTarget(choice, runtime, nodes, { projects, activeProjectId }, settingsProjectPath, sessionDirectory, area, scope);
}

export function settingsTarget(area: SettingsTargetArea) {
  return resolveTarget(
    useChoice.getState()[area], getRuntimeKey(), useNodesStore.getState(), useProjectsStore.getState(),
    useUIStore.getState().settingsProjectPath, useSessionUIStore.getState().currentSessionDirectory, area,
  );
}

export function captureSettingsDirectory(area: SettingsTargetArea, directory: string | null, runtimeActive = captureRuntimeInstance()) {
  return () => {
    const target = settingsTarget(area);
    if (!runtimeActive() || !target.available || target.routeDirectory !== directory) throw new Error('The selected checkout is unavailable.');
    return directory;
  };
}
