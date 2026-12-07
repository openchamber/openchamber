import { normalizePath } from '@/lib/pathNormalization';
import { checkoutHoldsDirectory } from '@/lib/worktrees/worktreePaths';
import { locationOf } from './location';
import { createMachineWorktreeIndex } from './machineProjectResolver';
import { nodeProjectsOn, useNodesStore } from './nodes-store';

export const machineCheckoutOf = (directory: string | null, hubProjectPath: string): string | null => {
  const target = normalizePath(directory);
  const location = locationOf(target);
  if (!target || location.kind !== 'node') return null;
  const projects = nodeProjectsOn(useNodesStore.getState().nodes, hubProjectPath)
    .flatMap(({ node, project }) => (node.id === location.nodeId ? [project] : []));
  const holding = projects.flatMap((project) => {
    const checkout = normalizePath(project.directory);
    return checkout && checkoutHoldsDirectory(checkout, target) ? [checkout] : [];
  }).sort((left, right) => right.length - left.length)[0];
  if (holding) return holding;
  const claimed = createMachineWorktreeIndex(projects).checkoutOf(target);
  if (claimed) return claimed;
  return projects.length === 1 ? normalizePath(projects[0]?.directory) : null;
};

export const isMachineWorktreeOf = (directory: string | null, hubProjectPath: string | null | undefined): boolean => {
  const target = normalizePath(directory);
  const checkout = target && hubProjectPath ? machineCheckoutOf(target, hubProjectPath) : null;
  return Boolean(target && checkout && !checkoutHoldsDirectory(checkout, target));
};
