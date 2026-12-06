import React from 'react';
import { noteMachineWorktrees } from '@/lib/locations/nodes-store';
import { listProjectWorktrees } from '@/lib/worktrees/worktreeManager';
import { machineWorktreeOptionsOf, type MachineTargetOption, type MachineWorktreeOption } from './machineTargetOptions';

const NO_WORKTREES: readonly MachineWorktreeOption[] = [];

export const useMachineWorktreeOptions = (
  enabled: boolean,
  projectId: string | null,
  machines: readonly MachineTargetOption[],
  refreshKey: string | null,
): readonly MachineWorktreeOption[] => {
  const roots = React.useMemo(() => machines.flatMap((option) => (option.unavailable ? [] : [option.value])), [machines]);
  const rootsKey = roots.join('\n');
  const [found, setFound] = React.useState<{ key: string; options: readonly MachineWorktreeOption[] }>({ key: '', options: NO_WORKTREES });
  React.useEffect(() => {
    if (!enabled || !projectId || roots.length === 0) return;
    let cancelled = false;
    void Promise.all(roots.map((root) => listProjectWorktrees({ id: projectId, path: root }, { force: true })
      .then((worktrees) => {
        noteMachineWorktrees(root, worktrees.map((worktree) => worktree.path));
        return machineWorktreeOptionsOf(root, worktrees);
      })
      .catch(() => null)))
      .then((lists) => {
        if (cancelled) return;
        setFound((previous) => {
          const kept = lists.flatMap((list, index) => list ?? previous.options.filter((option) => option.root === roots[index]));
          return { key: rootsKey, options: kept };
        });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, projectId, refreshKey, roots, rootsKey]);
  return enabled && found.key === rootsKey ? found.options : NO_WORKTREES;
};
