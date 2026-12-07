import { locationOf, machinePathOf, machineProjectOf } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { formatDirectoryName } from '@/lib/utils';
import { nodeProjectsOn, type NodeMark } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { unmatchedMachineProjects } from '@/components/session/sidebar/list/machineProjects';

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
  if (location.kind !== 'node' || !loaded) return null;
  const mark = nodes.get(location.nodeId);
  if (mark?.reach === 'online') return null;
  return mark?.name || unnamed;
};

export const spaceHostProjectOf = (project: { id: string; path: string; kind?: 'chat' | 'project' } | null): { id: string; path: string } | null => (
  project && project.kind !== 'chat' && !traitsOf(project.path).foreignDisk ? { id: project.id, path: project.path } : null
);
