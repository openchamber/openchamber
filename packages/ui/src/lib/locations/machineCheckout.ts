import { normalizePath } from '@/lib/pathNormalization';
import { checkoutHoldsDirectory } from '@/lib/worktrees/worktreePaths';
import { locationOf } from './location';
import { nodeProjectsOn, useNodesStore } from './nodes-store';

export const machineCheckoutOf = (directory: string | null, hubProjectPath: string): string | null => {
  const location = locationOf(directory);
  if (location.kind !== 'node') return null;
  const match = nodeProjectsOn(useNodesStore.getState().nodes, hubProjectPath).find(({ node }) => node.id === location.nodeId);
  return match ? normalizePath(match.project.directory) : null;
};

export const isMachineWorktreeOf = (directory: string | null, hubProjectPath: string | null | undefined): boolean => {
  const target = normalizePath(directory);
  const checkout = target && hubProjectPath ? machineCheckoutOf(target, hubProjectPath) : null;
  return Boolean(target && checkout && !checkoutHoldsDirectory(checkout, target));
};
