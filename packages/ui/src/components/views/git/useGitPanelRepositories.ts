import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import type { useProjectRepositories } from '@/hooks/useProjectRepositories';
import type { GitStatus } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { awaitsAutoNestedRepo } from '@/lib/nestedRepositories';
import { activatesRepository, type RepositoryFileAction } from '@/lib/projectRepositories';
import { useAutoNestedRepoExclusions, useGitStore } from '@/stores/useGitStore';
import { useUIStore } from '@/stores/useUIStore';
import type { GitIndexMutationDirection } from './gitIndexMutationQueue';
import { useRepositoriesWithKept } from '../diffView/keptDiffs';
import type { RepositoryListing } from './RepositoryRows';
import { useRepositoryChangeGroups } from './useRepositoryChangeGroups';
import { useWorkingChangeActions } from './useWorkingChangeActions';
import { useWorkingDiffFreshness } from './useWorkingDiffFreshness';
import type { WorkingEntry } from './workingEntry';

export function useGitPanelRepositories(options: {
  owner: ReturnType<typeof useProjectRepositories>;
  root: string | null;
  visible: boolean;
  onViewDiff: (path: string, staged: boolean) => void;
  setSelectedEntry: React.Dispatch<React.SetStateAction<WorkingEntry | null>>;
  onChoice: () => void;
}) {
  const { owner, root, visible, onViewDiff, setSelectedEntry, onChoice } = options;
  const showAllRepositories = useUIStore((state) => state.gitShowAllRepositories);
  const setShowAllRepositories = useUIStore((state) => state.setGitShowAllRepositories);
  const { t } = useI18n();
  const { activate, refresh, retryDiscovery, repositories, withoutCleanRead, discovery, active } = owner;
  const { withFiles, withoutChanges } = useRepositoriesWithKept(repositories, owner);
  const { moveChangePaths, revertFile, revertPaths, revertingOf, hasPendingIndexMutation } = useWorkingChangeActions();
  const clearDiffCache = useGitStore((state) => state.clearDiffCache);

  const actIn = React.useCallback((repository: string, action: RepositoryFileAction) => {
    if (activatesRepository(action)) activate(repository);
  }, [activate]);
  const move = React.useCallback((repository: string, paths: string[], direction: GitIndexMutationDirection) => {
    actIn(repository, direction);
    moveChangePaths(repository, paths, direction);
  }, [actIn, moveChangePaths]);
  const revertOne = React.useCallback((repository: string, path: string) => {
    actIn(repository, 'discard');
    void revertFile(repository, path);
  }, [actIn, revertFile]);
  const revertDirectory = React.useCallback((repository: string, paths: string[]) => {
    actIn(repository, 'discard');
    return revertPaths(repository, paths, { everything: false, scope: 'working' });
  }, [actIn, revertPaths]);
  const revertAll = React.useCallback(
    (repository: string, paths: string[]) => revertPaths(repository, paths, { everything: true }),
    [revertPaths],
  );

  const listed = repositories.filter((repository) => repository.read.kind !== 'not-repository').length;
  const excluded = useAutoNestedRepoExclusions(root);
  const picksByHand = listed > 0 && !active && owner.rootIsGitRepo === false
    && !awaitsAutoNestedRepo({ root, rootIsGitRepo: owner.rootIsGitRepo, nestedRepos: owner.nestedRepos, nestedRepoSelection: owner.nestedRepoSelection, excluded });
  const discoveryFailed = discovery.kind === 'failed';
  const hasMultipleRepositories = listed > 1;
  const listsRepositories = (showAllRepositories && hasMultipleRepositories) || picksByHand || (discoveryFailed && listed > 0);
  const displayedWithFiles = React.useMemo(() => {
    if (listsRepositories || !active) return withFiles;
    return [active];
  }, [active, listsRepositories, withFiles]);
  const changeGroups = useRepositoryChangeGroups({
    repositories: displayedWithFiles, named: listsRepositories, revertingOf, t, onMove: move, onRevertFile: revertOne, onViewDiff,
  });

  const directories = React.useMemo(() => repositories.map((repository) => repository.directory), [repositories]);
  const { contentRevisionOf: hintedRevisionOf } = useWorkingDiffFreshness({ visible, root, directories, clearDiffCache });
  const indexRevisions = useGitStore(useShallow((state) => directories.map((directory) => state.directories.get(directory)?.indexRevision ?? 0)));
  const contentRevisionOf = React.useCallback((repository: string, path: string): number => (
    (indexRevisions[directories.indexOf(repository)] ?? 0) + hintedRevisionOf(repository, path)
  ), [directories, hintedRevisionOf, indexRevisions]);

  const diffStatsOf = React.useCallback((repository: string): GitStatus['diffStats'] => (
    repositories.find((listed) => listed.directory === repository)?.diffStats
  ), [repositories]);

  const selectEntry = React.useCallback((entry: WorkingEntry) => {
    onChoice();
    setSelectedEntry(entry);
    activate(entry.repository);
  }, [activate, onChoice, setSelectedEntry]);
  const revealEntry = React.useCallback((entry: WorkingEntry) => {
    onChoice();
    setSelectedEntry(entry);
  }, [onChoice, setSelectedEntry]);
  const activateRepository = React.useCallback((directory: string) => {
    onChoice();
    setSelectedEntry((current) => (current?.repository === directory ? current : null));
    activate(directory);
  }, [activate, onChoice, setSelectedEntry]);

  const activeRef = React.useRef(active?.directory ?? null);
  activeRef.current = active?.directory ?? null;
  const describeResult = React.useCallback((directory: string, message: string): string => {
    const name = listsRepositories && activeRef.current !== directory ? repositories.find((repository) => repository.directory === directory)?.label : undefined;
    return name ? t('gitView.repositories.resultIn', { message, name }) : message;
  }, [listsRepositories, repositories, t]);
  const incomplete = discovery.kind === 'listed' && discovery.completeness === 'incomplete';
  const listing = React.useMemo<RepositoryListing | null>(() => (listsRepositories ? {
    shown: withFiles,
    clean: withoutChanges,
    unread: withoutCleanRead.filter((repository) => repository.read.kind !== 'pending'),
    incomplete,
    discoveryFailed,
    directories,
    active,
    onActivate: activateRepository,
    onAction: actIn,
    onRetry: refresh,
    onRetryDiscovery: retryDiscovery,
  } : null), [actIn, activateRepository, active, directories, discoveryFailed, incomplete, listsRepositories, refresh, retryDiscovery, withFiles, withoutChanges, withoutCleanRead]);

  const pickerRepositories = React.useMemo(() => {
    const eligible = repositories
      .filter((repository) => repository.read.kind !== 'not-repository')
      .map((repository) => repository.directory);
    return eligible.length > 1 ? eligible : null;
  }, [repositories]);
  return {
    changeGroups, listing, contentRevisionOf, diffStatsOf, selectEntry, revealEntry, activateRepository, revertAll, revertDirectory, revertPaths, hasPendingIndexMutation,
    describeResult, picksByHand, pickerRepositories, allRepositoryDirectories: directories,
    showAllRepositories: hasMultipleRepositories ? showAllRepositories : undefined,
    setShowAllRepositories,
    activeName: listsRepositories ? active?.label ?? null : null,
    headerName: active && (hasMultipleRepositories || listsRepositories || !active.isRoot) ? active.label : null,
  };
}
