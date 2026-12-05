import { locationOf } from '@/lib/locations/location';
import { nodeProjectsOn, type NodeMark } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { unmatchedMachineProjects } from '@/components/session/sidebar/list/machineProjects';

export type MachineTargetOption = { value: string; label: string; unavailable?: true };

export const machineTargetOptions = (
  nodes: ReadonlyMap<string, NodeMark>,
  projectDirectory: string | null,
  selectedDirectory: string | null,
  unnamed: string,
): MachineTargetOption[] => nodeProjectsOn(nodes, projectDirectory).flatMap(({ node, project }): MachineTargetOption[] => {
  const value = normalizePath(project.directory);
  if (!value) return [];
  const label = node.name || unnamed;
  if (node.reach === 'online') return [{ value, label }];
  return value === selectedDirectory ? [{ value, label, unavailable: true }] : [];
});

export const machineDraftProjects = (
  nodes: ReadonlyMap<string, NodeMark>,
  registered: readonly { path: string }[],
): ReadonlyMap<string, { id: string; path: string; label: string; kind: 'project' }> => {
  const hubRoots = new Set(registered.flatMap((project) => normalizePath(project.path) ?? []));
  return new Map(unmatchedMachineProjects(nodes, hubRoots).map((project) => [project.id, { id: project.id, path: project.path, label: project.label, kind: 'project' as const }]));
};

export const unavailableMachineOf = (nodes: ReadonlyMap<string, NodeMark>, directory: string | null, unnamed: string): string | null => {
  const location = locationOf(directory);
  if (location.kind !== 'node' || nodes.size === 0) return null;
  const mark = nodes.get(location.nodeId);
  if (mark?.reach === 'online') return null;
  return mark?.name || unnamed;
};
