import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { toast } from '@/components/ui';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { mapWithConcurrency } from '@/lib/concurrency';
import { useI18n } from '@/lib/i18n';
import { isAmbiguousTransportFailure } from '@/lib/relay/transport-error';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useGitStore } from '@/stores/useGitStore';
import { isStagedStatusFile } from '../diffView/diffData';
import { captureGitActionRuntime } from './gitActionRuntime';
import { createGitIndexMutationQueue, type GitIndexMutationDirection } from './gitIndexMutationQueue';
import { pathsOf, withPaths, withoutPaths, type RepositoryPaths } from './workingEntry';

const GIT_RECONCILE_DELAY_MS = 15000;
const REVERT_PATHS_CONCURRENCY = 2;

const NO_MARKED_PATHS: RepositoryPaths = new Map();
const NO_REPOSITORIES: ReadonlySet<string> = new Set();

type RevertPathsOptions = { everything: boolean; scope?: 'all' | 'working' };

const lastStatusReadOf = (repository: string): number => useGitStore.getState().directories.get(repository)?.lastStatusFetch ?? 0;

export function useWorkingChangeActions() {
  const { git } = useRuntimeAPIs();
  const { t } = useI18n();
  const { fetchStatus, fetchBranches, moveStatusPathsOptimistically, restoreStatus, bumpIndexRevision } = useGitStore(useShallow((state) => ({
    fetchStatus: state.fetchStatus,
    fetchBranches: state.fetchBranches,
    moveStatusPathsOptimistically: state.moveStatusPathsOptimistically,
    restoreStatus: state.restoreStatus,
    bumpIndexRevision: state.bumpIndexRevision,
  })));

  const [movingPaths, setMovingPaths] = React.useState<RepositoryPaths>(NO_MARKED_PATHS);
  const [revertingPaths, setRevertingPaths] = React.useState<RepositoryPaths>(NO_MARKED_PATHS);
  const [revertingEverything, setRevertingEverything] = React.useState<ReadonlySet<string>>(NO_REPOSITORIES);
  const revertingRef = React.useRef({ paths: revertingPaths, everything: revertingEverything });
  revertingRef.current = { paths: revertingPaths, everything: revertingEverything };

  const reconcilesRef = React.useRef(new Map<string, () => void>());
  const cancelFlushRef = React.useRef<(() => void) | null>(null);
  const flushRef = React.useRef<(() => void) | null>(null);

  const scheduleReconcile = React.useCallback((repository: string, overwritten = false) => {
    const reconciles = reconcilesRef.current;
    reconciles.get(repository)?.();
    reconciles.set(repository, afterDelay(overwritten ? 0 : GIT_RECONCILE_DELAY_MS, () => {
      reconciles.delete(repository);
      void fetchStatus(repository, git, { silent: true, force: overwritten });
    }));
  }, [fetchStatus, git]);

  const scheduleFlush = React.useCallback(() => {
    if (cancelFlushRef.current) return;
    cancelFlushRef.current = afterDelay(0, () => {
      cancelFlushRef.current = null;
      flushRef.current?.();
    });
  }, []);

  const queue = React.useMemo(() => createGitIndexMutationQueue({
    runMutation: async ({ directory, direction, paths }) => {
      if (direction === 'stage') {
        if (git.stageGitFiles) await git.stageGitFiles(directory, paths);
        else await Promise.all(paths.map((path) => git.stageGitFile(directory, path)));
        return;
      }
      if (git.unstageGitFiles) await git.unstageGitFiles(directory, paths);
      else await Promise.all(paths.map((path) => git.unstageGitFile(directory, path)));
    },
    onMutationComplete: ({ directory, readAt }) => {
      bumpIndexRevision(directory);
      scheduleReconcile(directory, lastStatusReadOf(directory) !== readAt);
    },
    onMutationError: ({ directory, direction, rollback }, error) => {
      rollback?.();
      bumpIndexRevision(directory);
      scheduleReconcile(directory);
      const fallback = direction === 'stage' ? t('gitView.toast.stageFileFailed') : t('gitView.toast.unstageFileFailed');
      toast.error(error instanceof Error ? error.message : fallback);
    },
    onPathsComplete: (paths, directory) => setMovingPaths((previous) => withoutPaths(previous, directory, paths)),
    scheduleFlush,
  }), [bumpIndexRevision, git, scheduleFlush, scheduleReconcile, t]);

  React.useEffect(() => {
    flushRef.current = queue.flush;
    return () => {
      flushRef.current = null;
      queue.clear();
    };
  }, [queue]);

  React.useEffect(() => {
    const reconciles = reconcilesRef.current;
    return () => {
      reconciles.forEach((cancel) => cancel());
      reconciles.clear();
      cancelFlushRef.current?.();
      cancelFlushRef.current = null;
    };
  }, []);

  const moveChangePaths = React.useCallback((repository: string, paths: string[], direction: GitIndexMutationDirection) => {
    if (!repository || paths.length === 0) return;
    const uniquePaths = Array.from(new Set(paths));
    setMovingPaths((previous) => withPaths(previous, repository, uniquePaths));
    const previousStatus = moveStatusPathsOptimistically(repository, uniquePaths, direction);
    queue.enqueue({
      directory: repository,
      direction,
      paths: new Set(uniquePaths),
      readAt: lastStatusReadOf(repository),
      rollback: () => restoreStatus(repository, previousStatus),
    });
    scheduleFlush();
  }, [moveStatusPathsOptimistically, queue, restoreStatus, scheduleFlush]);

  const refreshStatusAndBranches = React.useCallback(async (repository: string) => {
    await Promise.all([fetchStatus(repository, git), fetchBranches(repository, git)]).catch(() => undefined);
  }, [fetchBranches, fetchStatus, git]);

  const revertFile = React.useCallback(async (repository: string, path: string) => {
    if (!repository) return;
    setRevertingPaths((previous) => withPaths(previous, repository, [path]));
    try {
      await git.revertGitFile(repository, path, { scope: 'working' });
      toast.success(t('gitView.toast.revertedFile', { path }));
      await refreshStatusAndBranches(repository);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('gitView.toast.revertFailed'));
    } finally {
      setRevertingPaths((previous) => withoutPaths(previous, repository, [path]));
    }
  }, [git, refreshStatusAndBranches, t]);

  const revertPaths = React.useCallback(async (repository: string, paths: string[], { everything, scope = 'all' }: RevertPathsOptions) => {
    if (!repository || paths.length === 0) return;
    const uniquePaths = Array.from(new Set(paths));
    const reverting = revertingRef.current;
    const alreadyReverting = pathsOf(reverting.paths, repository);
    if (reverting.everything.has(repository) || uniquePaths.some((path) => alreadyReverting.has(path))) return;

    const stagedPaths = new Set((useGitStore.getState().directories.get(repository)?.status?.files ?? []).filter(isStagedStatusFile).map((file) => file.path));
    const touchesStagedIndex = scope === 'all' && uniquePaths.some((path) => stagedPaths.has(path));
    const action = everything ? captureGitActionRuntime(repository, git) : null;

    if (everything) setRevertingEverything((previous) => new Set([...previous, repository]));
    setRevertingPaths((previous) => withPaths(previous, repository, uniquePaths));

    const failed: string[] = [];
    let needsReconciliation = false;
    try {
      await mapWithConcurrency(uniquePaths, REVERT_PATHS_CONCURRENCY, async (path) => {
        if (action?.isCurrentVisit() === false) return;
        try {
          await git.revertGitFile(repository, path, { scope });
          needsReconciliation = true;
        } catch (error) {
          needsReconciliation ||= isAmbiguousTransportFailure(error);
          failed.push(error instanceof Error ? error.message : t('gitView.toast.revertFailed'));
        }
      });
      if (action?.isCurrentVisit() === false) {
        if (needsReconciliation) action.reconcileIfReturned();
        return;
      }

      if (touchesStagedIndex && failed.length < uniquePaths.length) bumpIndexRevision(repository);
      await refreshStatusAndBranches(repository);
      if (action?.isCurrentVisit() === false) {
        if (needsReconciliation) action.reconcileIfReturned();
        return;
      }

      const succeeded = uniquePaths.length - failed.length;
      if (failed.length === 0) {
        toast.success(succeeded === 1
          ? t('gitView.toast.revertedFilesSingle', { count: succeeded })
          : t('gitView.toast.revertedFilesPlural', { count: succeeded }));
      } else if (succeeded === 0) {
        toast.error(failed[0] || t('gitView.toast.revertFailed'));
      } else {
        toast.warning(succeeded === 1
          ? t('gitView.toast.revertedSomeSingle', { success: succeeded, failed: failed.length })
          : t('gitView.toast.revertedSomePlural', { success: succeeded, failed: failed.length }));
      }
    } finally {
      setRevertingPaths((previous) => withoutPaths(previous, repository, uniquePaths));
      if (everything) setRevertingEverything((previous) => new Set([...previous].filter((entry) => entry !== repository)));
    }
  }, [bumpIndexRevision, git, refreshStatusAndBranches, t]);

  const revertingOf = React.useCallback((repository: string) => (
    { paths: pathsOf(revertingPaths, repository), everything: revertingEverything.has(repository) }
  ), [revertingEverything, revertingPaths]);

  const hasPendingIndexMutation = (repository: string | null | undefined): boolean => (
    (repository ? pathsOf(movingPaths, repository).size > 0 : false) || queue.size() > 0 || queue.isRunning()
  );

  return { moveChangePaths, revertFile, revertPaths, revertingOf, hasPendingIndexMutation };
}
