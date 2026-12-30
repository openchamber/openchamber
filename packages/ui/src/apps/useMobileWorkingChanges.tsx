import React from 'react';

import { toast } from '@/components/ui';
import type { ChangesPanelExtraRow } from '@/components/views/git/ChangesPanel';
import { captureGitActionRuntime } from '@/components/views/git/gitActionRuntime';
import { useRepositoryChangeGroups } from '@/components/views/git/useRepositoryChangeGroups';
import { stillChanged } from '@/components/views/diffView/changedFiles';
import { useRepositoriesWithKept } from '@/components/views/diffView/keptDiffs';
import type { WorkingChangesGroup } from '@/components/views/git/workingChangeGroups';
import { pathsOf, withPaths, withoutPaths, type RepositoryPaths } from '@/components/views/git/workingEntry';
import type { useNestedGitDirectory } from '@/hooks/useNestedGitDirectory';
import type { ProjectRepositoriesOwner } from '@/hooks/useProjectRepositories';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { GitStatus } from '@/lib/api/types';
import { stageGitFile, stageGitFiles, unstageGitFile, unstageGitFiles } from '@/lib/gitApi';
import { useI18n } from '@/lib/i18n';
import { isAmbiguousTransportFailure } from '@/lib/relay/transport-error';
import { awaitsAutoNestedRepo, repositoryLabel } from '@/lib/nestedRepositories';
import { activatesRepository, type ProjectRepository, type RepositoryFileAction } from '@/lib/projectRepositories';
import { useAutoNestedRepoExclusions, useGitStore } from '@/stores/useGitStore';
import { settleGitFileReverts } from './mobileChangesOperations';
import { MobileRepositoryListEnd, MobileRepositoryRow } from './MobileRepositoryRows';

type NestedGitDirectory = ReturnType<typeof useNestedGitDirectory>;

export type MobileChangesRepository = NestedGitDirectory & Partial<Omit<ProjectRepositoriesOwner, keyof NestedGitDirectory>>;

const REVERT_PATHS_CONCURRENCY = 2;
const NO_REPOSITORIES: ProjectRepository[] = [];
const NO_MARKED_PATHS: RepositoryPaths = new Map();
const NONE_REVERTING: ReadonlySet<string> = new Set();

export function useMobileWorkingChanges(options: {
  repository: MobileChangesRepository;
  rootDirectory: string;
  activeDirectory: string;
  activeStatus: GitStatus | null;
  onOpenDiff: (directory: string, path: string, staged: boolean) => void;
  onActivate: (directory: string) => void;
}) {
  const { repository, rootDirectory, activeDirectory, activeStatus, onOpenDiff, onActivate } = options;
  const { t } = useI18n();
  const { git } = useRuntimeAPIs();
  const fetchStatus = useGitStore((state) => state.fetchStatus);
  const fetchBranches = useGitStore((state) => state.fetchBranches);
  const [revertingPaths, setRevertingPaths] = React.useState<RepositoryPaths>(NO_MARKED_PATHS);
  const [revertingEverything, setRevertingEverything] = React.useState<ReadonlySet<string>>(NONE_REVERTING);
  const [cleanOpenIn, setCleanOpenIn] = React.useState<string | null>(null);
  const toggleClean = React.useCallback(() => {
    setCleanOpenIn((previous) => (previous === rootDirectory ? null : rootDirectory));
  }, [rootDirectory]);
  const activeRef = React.useRef(activeDirectory);
  activeRef.current = activeDirectory;
  const revertingRef = React.useRef(revertingEverything);
  revertingRef.current = revertingEverything;

  const listed = React.useMemo(
    () => (repository.repositories ?? NO_REPOSITORIES).filter((entry) => entry.read.kind !== 'not-repository'),
    [repository.repositories],
  );
  const excluded = useAutoNestedRepoExclusions(rootDirectory || null);
  const picksByHand = listed.length > 0 && repository.rootIsGitRepo === false && !listed.some((entry) => entry.directory === activeDirectory)
    && !awaitsAutoNestedRepo({ root: rootDirectory, rootIsGitRepo: repository.rootIsGitRepo, nestedRepos: repository.nestedRepos, nestedRepoSelection: repository.nestedRepoSelection, excluded });
  const lists = listed.length > 1 || picksByHand || (repository.discovery?.kind === 'failed' && listed.length > 0);
  const single = React.useMemo<ProjectRepository[]>(() => (activeDirectory && activeStatus ? [{
    directory: activeDirectory,
    label: '',
    isRoot: activeDirectory === rootDirectory,
    isActive: true,
    read: { kind: 'read' },
    branch: activeStatus.current,
    ahead: activeStatus.ahead,
    behind: activeStatus.behind,
    files: activeStatus.files,
    diffStats: activeStatus.diffStats,
  }] : NO_REPOSITORIES), [activeDirectory, activeStatus, rootDirectory]);
  const { withFiles, withoutChanges } = useRepositoriesWithKept(listed, { withFiles: repository.withFiles ?? NO_REPOSITORIES, withoutChanges: repository.withoutChanges ?? NO_REPOSITORIES });
  const shown = lists ? withFiles : single;

  const describeResult = React.useCallback((directory: string, message: string): string => {
    const name = lists && activeRef.current !== directory ? listed.find((entry) => entry.directory === directory)?.label : undefined;
    return name ? t('gitView.repositories.resultIn', { message, name }) : message;
  }, [listed, lists, t]);

  const activateIn = React.useCallback((directory: string) => {
    if (lists && directory !== activeRef.current) onActivate(directory);
  }, [lists, onActivate]);
  const actIn = React.useCallback((directory: string, action: RepositoryFileAction) => {
    if (activatesRepository(action)) activateIn(directory);
  }, [activateIn]);

  const refresh = React.useCallback(async (directory: string) => {
    await Promise.all([fetchStatus(directory, git), fetchBranches(directory, git)]).catch(() => undefined);
  }, [fetchBranches, fetchStatus, git]);

  const move = React.useCallback((directory: string, paths: string[], direction: 'stage' | 'unstage') => {
    if (!directory || paths.length === 0) return;
    actIn(directory, direction);
    void (async () => {
      try {
        if (direction === 'stage') {
          if (paths.length > 1) await stageGitFiles(directory, paths);
          else await stageGitFile(directory, paths[0]);
        } else if (paths.length > 1) await unstageGitFiles(directory, paths);
        else await unstageGitFile(directory, paths[0]);
        await refresh(directory);
      } catch (error) {
        const fallback = direction === 'stage' ? t('gitView.toast.stageFileFailed') : t('gitView.toast.unstageFileFailed');
        toast.error(describeResult(directory, error instanceof Error ? error.message : fallback));
      }
    })();
  }, [actIn, describeResult, refresh, t]);

  const revertFile = React.useCallback((directory: string, path: string) => {
    if (!directory) return;
    actIn(directory, 'discard');
    setRevertingPaths((previous) => withPaths(previous, directory, [path]));
    void (async () => {
      try {
        await git.revertGitFile(directory, path, { scope: 'unstaged' });
        toast.success(describeResult(directory, t('gitView.toast.revertedFile', { path })));
        await refresh(directory);
      } catch (error) {
        toast.error(describeResult(directory, error instanceof Error ? error.message : t('gitView.toast.revertFailed')));
      } finally {
        setRevertingPaths((previous) => withoutPaths(previous, directory, [path]));
      }
    })();
  }, [actIn, describeResult, git, refresh, t]);

  const revertAll = React.useCallback(async (paths: string[]) => {
    const directory = activeDirectory;
    if (!directory || paths.length === 0 || revertingRef.current.has(directory)) return;
    const uniquePaths = Array.from(new Set(paths));
    const { isCurrentVisit, reconcileIfReturned } = captureGitActionRuntime(directory, git);
    let reverted = false;
    setRevertingEverything((previous) => new Set([...previous, directory]));
    setRevertingPaths((previous) => withPaths(previous, directory, uniquePaths));
    try {
      const result = await settleGitFileReverts(uniquePaths, async (path) => {
        if (!isCurrentVisit()) return;
        await git.revertGitFile(directory, path);
        reverted = true;
      }, REVERT_PATHS_CONCURRENCY);
      if (!isCurrentVisit()) {
        if (reverted || result.failures.some(({ error }) => isAmbiguousTransportFailure(error))) reconcileIfReturned();
        return;
      }
      await refresh(directory);
      if (!isCurrentVisit()) {
        if (reverted) reconcileIfReturned();
        return;
      }
      const succeeded = uniquePaths.length - result.failures.length;
      if (result.failures.length === 0) {
        toast.success(describeResult(directory, succeeded === 1
          ? t('gitView.toast.revertedFilesSingle', { count: succeeded })
          : t('gitView.toast.revertedFilesPlural', { count: succeeded })));
      } else if (succeeded === 0) {
        toast.error(describeResult(directory, result.failures[0]?.error?.message ?? t('gitView.toast.revertFailed')));
      } else {
        toast.warning(describeResult(directory, succeeded === 1
          ? t('gitView.toast.revertedSomeSingle', { success: succeeded, failed: result.failures.length })
          : t('gitView.toast.revertedSomePlural', { success: succeeded, failed: result.failures.length })));
      }
    } catch (error) {
      if (isCurrentVisit()) toast.error(describeResult(directory, error instanceof Error ? error.message : t('gitView.toast.revertFailed')));
    } finally {
      setRevertingPaths((previous) => withoutPaths(previous, directory, uniquePaths));
      setRevertingEverything((previous) => new Set([...previous].filter((entry) => entry !== directory)));
    }
  }, [activeDirectory, describeResult, git, refresh, t]);

  const revertingOf = React.useCallback((directory: string) => (
    { paths: pathsOf(revertingPaths, directory), everything: revertingEverything.has(directory) }
  ), [revertingEverything, revertingPaths]);

  const openDiff = React.useCallback((path: string, staged: boolean, directory: string) => {
    activateIn(directory);
    onOpenDiff(directory, path, staged);
  }, [activateIn, onOpenDiff]);

  const groups = useRepositoryChangeGroups({
    repositories: shown, named: lists, revertingOf, t, onMove: move, onRevertFile: revertFile, onViewDiff: openDiff,
  });

  const { withoutCleanRead, discovery, refresh: retryRead, retryDiscovery } = repository;
  const rowsFor = React.useCallback((listedGroups: readonly WorkingChangesGroup[], note: React.ReactNode) => {
    if (!lists) return null;
    const before = new Map<string, ChangesPanelExtraRow[]>();
    let waiting: ChangesPanelExtraRow[] = [];
    for (const entry of shown) {
      const under = listedGroups.filter((group) => group.repository === entry.directory);
      const shownCount = new Set(under.flatMap((group) => stillChanged(group.entries).map((file) => file.path))).size;
      waiting.push({
        key: `repository:${entry.directory}`,
        node: <MobileRepositoryRow repository={entry} shownCount={shownCount} active={entry.directory === activeDirectory} onActivate={onActivate} />,
      });
      const first = under[0];
      if (!first) continue;
      before.set(first.id, waiting);
      waiting = [];
    }
    const unread = (withoutCleanRead ?? NO_REPOSITORIES).filter((entry) => entry.read.kind !== 'pending');
    const end = (
      <MobileRepositoryListEnd
        clean={withoutChanges}
        unread={unread}
        incomplete={discovery?.kind === 'listed' && discovery.completeness === 'incomplete'}
        discoveryFailed={discovery?.kind === 'failed'}
        followsOthers={shown.length > 0 || unread.length > 0}
        activeDirectory={activeDirectory}
        cleanExpanded={cleanOpenIn === rootDirectory}
        onToggleClean={toggleClean}
        onActivate={onActivate}
        onRetry={(directory) => retryRead?.(directory)}
        onRetryDiscovery={() => retryDiscovery?.()}
      />
    );
    return { before, after: [...waiting, ...(note ? [{ key: 'repositories-note', node: note }] : []), { key: 'repositories-end', node: end }] };
  }, [activeDirectory, cleanOpenIn, discovery, lists, onActivate, retryDiscovery, retryRead, rootDirectory, shown, toggleClean, withoutChanges, withoutCleanRead]);

  const active = lists ? listed.find((entry) => entry.directory === activeDirectory) ?? null : null;
  const revertIn = React.useMemo(
    () => (lists ? (active ? { directory: active.directory, label: active.label } : null) : undefined),
    [active, lists],
  );

  return {
    lists,
    groups,
    rowsFor,
    openDiff,
    revertIn,
    activeName: active?.label ?? null,
    headerName: active?.label ?? (activeDirectory.startsWith(`${rootDirectory}/`) ? repositoryLabel(activeDirectory, rootDirectory) : null),
    isRevertingAll: revertingEverything.has(activeDirectory),
    revertAll,
    describeResult,
  };
}
