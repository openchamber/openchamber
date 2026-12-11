import { locationOf, machinePathOf, machineProjectOf, nodeIdOfLocation } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { formatDirectoryName } from '@/lib/utils';
import { nodeProjectsOn, type NodeMark } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { createProjectIdFromPath } from '@/lib/projectId';
import { matchSidebarHubProject, unmatchedMachineProjects } from '@/components/session/sidebar/list/machineProjects';
import type { DraftTargetProject } from './useDraftTarget';

export const LOCAL_MACHINE_ID = 'local';

export type DraftMachineOption = {
  id: string;
  label: string;
  isLocal?: true;
  unavailable?: true;
};

export const draftMachineOptions = (
  nodes: ReadonlyMap<string, NodeMark>,
  selectedMachineId: string | null,
  thisComputerLabel: string,
  unnamed: string,
): DraftMachineOption[] => {
  if (nodes.size === 0 && !selectedMachineId) return [];
  const remotes = Array.from(nodes.values())
    .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    .flatMap((node): DraftMachineOption[] => {
      const label = node.name || unnamed;
      if (node.reach === 'online') return [{ id: node.id, label }];
      return node.id === selectedMachineId ? [{ id: node.id, label, unavailable: true }] : [];
    });
  if (selectedMachineId && !remotes.some((option) => option.id === selectedMachineId)) {
    remotes.push({ id: selectedMachineId, label: unnamed, unavailable: true });
  }
  if (remotes.length === 0) return [];
  return [{ id: LOCAL_MACHINE_ID, label: thisComputerLabel, isLocal: true }, ...remotes];
};

export const projectsForMachine = (
  nodes: ReadonlyMap<string, NodeMark>,
  machineId: string | null,
  configuredProjects: readonly DraftTargetProject[],
  chatProject: DraftTargetProject,
): DraftTargetProject[] => {
  if (!machineId) return [chatProject, ...configuredProjects];
  const node = nodes.get(machineId);
  if (!node) return [];
  const hubByRoot = new Map<string, DraftTargetProject>();
  for (const project of configuredProjects) {
    const root = normalizePath(project.path);
    if (root) hubByRoot.set(root, project);
  }
  const hubRoots = new Set(hubByRoot.keys());
  return node.projects.flatMap((project): DraftTargetProject[] => {
    const key = normalizePath(project.directory);
    if (!key) return [];
    const hubRoot = matchSidebarHubProject(project, hubRoots);
    const hub = hubRoot ? hubByRoot.get(hubRoot) : undefined;
    if (hub) return [{ ...hub, path: key }];
    return [{
      id: createProjectIdFromPath(key),
      path: key,
      label: project.name || formatDirectoryName(project.path, null) || project.path,
      kind: 'project',
    }];
  });
};

export const listedDraftProjectId = (project: { id: string; path: string } | null, listed: readonly DraftTargetProject[]): string | undefined => (
  listed.find((entry) => entry.path === project?.path)?.id ?? project?.id
);

export type MachineTargetOption = { value: string; label: string; unavailable?: true; missing?: true; startsInWorktree?: true };

const SEND_FIRST_PREFIX = 'machine-send:';

export const sendFirstMachineOf = (value: string): string | null => (value.startsWith(SEND_FIRST_PREFIX) ? value.slice(SEND_FIRST_PREFIX.length) : null);

export type MachineWorktreeOption = { value: string; label: string; root: string };

export const machineWorktreeOptionsOf = (
  root: string,
  worktrees: readonly { path: string; branch?: string; label?: string; name?: string }[],
): MachineWorktreeOption[] => worktrees.flatMap((worktree) => {
  const value = normalizePath(worktree.path);
  if (!value || value === root) return [];
  const label = worktree.branch?.trim() || worktree.label?.trim() || worktree.name?.trim() || formatDirectoryName(machinePathOf(value), null) || value;
  return [{ value, label, root }];
});

export const machineTargetOptions = (
  nodes: ReadonlyMap<string, NodeMark>,
  projectDirectory: string | null,
  selectedDirectory: string | null,
  unnamed: string,
): MachineTargetOption[] => {
  const present = nodeProjectsOn(nodes, projectDirectory);
  const there = present.flatMap(({ node, project }): MachineTargetOption[] => {
    const value = normalizePath(project.directory);
    if (!value) return [];
    const label = node.name || unnamed;
    if (node.reach === 'online') return [{ value, label, ...(project.startsInWorktree && { startsInWorktree: true }) }];
    return value === selectedDirectory ? [{ value, label, unavailable: true }] : [];
  });
  if (!projectDirectory || traitsOf(projectDirectory).foreignDisk) return there;
  const holding = new Set(present.map(({ node }) => node.id));
  const missing = Array.from(nodes.values()).flatMap((node): MachineTargetOption[] => (
    node.reach === 'online' && !holding.has(node.id) ? [{ value: `${SEND_FIRST_PREFIX}${node.id}`, label: node.name || unnamed, missing: true }] : []
  ));
  return [...there, ...missing];
};

export const machineDraftProjects = (
  nodes: ReadonlyMap<string, NodeMark>,
  registered: readonly { path: string }[],
): ReadonlyMap<string, { id: string; path: string; label: string; kind: 'project' }> => {
  const hubRoots = new Set(registered.flatMap((project) => normalizePath(project.path) ?? []));
  return new Map(unmatchedMachineProjects(nodes, hubRoots).map((project) => [project.id, { id: project.id, path: project.path, label: project.label, kind: 'project' as const }]));
};

export const keptMachineProject = (projectId: string, directory: string | null): { id: string; path: string; label: string; kind: 'project' } | null => {
  const project = machineProjectOf(projectId, directory);
  return project ? { ...project, label: formatDirectoryName(machinePathOf(project.path), null) || project.path, kind: 'project' } : null;
};

export const unavailableMachineOf = (nodes: ReadonlyMap<string, NodeMark>, loaded: boolean, directory: string | null, unnamed: string): string | null => {
  const location = locationOf(directory);
  if (location.kind !== 'node') return null;
  const mark = nodes.get(location.nodeId);
  if (!loaded && !mark) return null;
  if (mark?.reach === 'online') return null;
  return mark?.name || unnamed;
};

export const spaceHostProjectOf = (project: { id: string; path: string; kind?: 'chat' | 'project' } | null): { id: string; path: string } | null => (
  project && project.kind !== 'chat' && !traitsOf(project.path).foreignDisk ? { id: project.id, path: project.path } : null
);

export const resolveDraftMachineState = (
  selectedMachineId: string | null,
  machineOptions: readonly DraftMachineOption[],
  machineBranchOptions: readonly MachineTargetOption[],
  machineWorktreeOptions: readonly MachineWorktreeOption[],
  projectPath: string,
  thisComputerLabel: string,
) => {
  const selectedMachineValue = selectedMachineId ?? LOCAL_MACHINE_ID;
  const selectedMachineOption = machineOptions.find((option) => option.id === selectedMachineValue) ?? null;
  const selectedMachineLabel = selectedMachineOption?.label ?? thisComputerLabel;
  const selectedRemoteTarget = selectedMachineId !== null
    ? machineBranchOptions.find((option) => nodeIdOfLocation(option.value) === selectedMachineId) ?? null
    : null;
  const fallbackRoot = selectedMachineId !== null ? normalizePath(projectPath) : null;
  const selectedRemoteRoot = selectedRemoteTarget?.value
    ?? (fallbackRoot && nodeIdOfLocation(fallbackRoot) === selectedMachineId ? fallbackRoot : null);
  const selectedRemoteWorktrees = selectedRemoteRoot
    ? machineWorktreeOptions.filter((option) => option.root === selectedRemoteRoot)
    : [];
  return { selectedMachineValue, selectedMachineOption, selectedMachineLabel, selectedRemoteTarget, selectedRemoteRoot, selectedRemoteWorktrees };
};
