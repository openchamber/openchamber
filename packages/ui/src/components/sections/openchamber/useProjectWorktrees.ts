import React from 'react';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { ProjectRef } from '@/lib/worktrees/worktreeManager';
import type { WorktreeMetadata } from '@/types/worktree';

export function useProjectWorktrees(
  projectRef: ProjectRef | null,
  isGitRepo: boolean | null,
  sessionsKey: string,
  listWorktrees: (project: ProjectRef) => Promise<WorktreeMetadata[]>,
) {
  const [availableWorktrees, setAvailableWorktrees] = React.useState<WorktreeMetadata[]>([]);
  const [isLoadingWorktrees, setIsLoadingWorktrees] = React.useState(false);
  const storeWorktrees = useSessionUIStore((state) => state.availableWorktrees);

  React.useEffect(() => {
    if (!projectRef || isGitRepo === false) {
      setAvailableWorktrees([]);
      setIsLoadingWorktrees(false);
      return;
    }

    let cancelled = false;
    setIsLoadingWorktrees(true);
    setAvailableWorktrees([]);
    void (async () => {
      try {
        const worktrees = await listWorktrees(projectRef);
        if (!cancelled) setAvailableWorktrees(worktrees);
      } catch {
        // Keep the last known list on failure.
      } finally {
        if (!cancelled) setIsLoadingWorktrees(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectRef, isGitRepo, listWorktrees]);

  React.useEffect(() => {
    if (!isGitRepo || !projectRef) return;

    let cancelled = false;
    void (async () => {
      try {
        const worktrees = await listWorktrees(projectRef);
        if (!cancelled) setAvailableWorktrees(worktrees);
      } catch {
        // Keep the last known list on failure.
      }
    })();
    return () => { cancelled = true; };
  }, [sessionsKey, storeWorktrees, isGitRepo, projectRef, listWorktrees]);

  return { availableWorktrees, isLoadingWorktrees };
}
