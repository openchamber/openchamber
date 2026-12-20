import React from 'react';
import { noteMachineWorktrees } from '@/lib/locations/nodes-store';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { listProjectWorktrees } from '@/lib/worktrees/worktreeManager';
import { machineWorktreeOptionsOf, type MachineTargetOption, type MachineWorktreeOption } from './machineTargetOptions';

const NO_WORKTREES: readonly MachineWorktreeOption[] = [];

type Snapshot = { runtime: string; projectId: string; rootsKey: string; options: readonly MachineWorktreeOption[] };

export const useMachineWorktreeOptions = (
  enabled: boolean,
  projectId: string | null,
  machines: readonly MachineTargetOption[],
  refreshKey: string | null,
): readonly MachineWorktreeOption[] => {
  const runtime = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const roots = machines.flatMap((option) => (option.unavailable || option.missing ? [] : [option.value]));
  const rootsKey = JSON.stringify(roots);
  const requestKey = JSON.stringify({ roots, refreshKey });
  const [cache] = React.useState(() => {
    let snapshot: Snapshot | null = null;
    return {
      read: () => snapshot,
      write: (next: Snapshot) => { snapshot = next; },
    };
  });
  const subscribe = React.useCallback((notify: () => void) => {
    if (!enabled || !projectId || getRuntimeKey() !== runtime) return () => {};
    const { roots }: { roots: string[] } = JSON.parse(requestKey);
    if (roots.length === 0) return () => {};
    let subscribed = true;
    const runtimeActive = captureRuntimeInstance();
    void Promise.all(roots.map((root) => listProjectWorktrees({ id: projectId, path: root }, { force: true })
      .then((worktrees) => {
        if (!subscribed || !runtimeActive()) return null;
        noteMachineWorktrees(root, worktrees.map((worktree) => worktree.path));
        return machineWorktreeOptionsOf(root, worktrees);
      })
      .catch(() => null)))
      .then((lists) => {
        if (!subscribed || !runtimeActive()) return;
        const snapshot = cache.read();
        const previous = snapshot?.runtime === runtime && snapshot.projectId === projectId ? snapshot.options : NO_WORKTREES;
        const options = lists.flatMap((list, index) => list ?? previous.filter((option) => option.root === roots[index]));
        cache.write({ runtime, projectId, rootsKey, options });
        notify();
      });
    return () => {
      subscribed = false;
    };
  }, [cache, enabled, projectId, requestKey, rootsKey, runtime]);
  const read = () => {
    const snapshot = cache.read();
    return enabled && snapshot?.runtime === runtime && snapshot.projectId === projectId && snapshot.rootsKey === rootsKey
      ? snapshot.options : NO_WORKTREES;
  };
  return React.useSyncExternalStore(subscribe, read, () => NO_WORKTREES);
};
