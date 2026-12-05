import { nodeProjectsOn, type NodeMark } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';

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
