import React from 'react';
import { findRepoFile, isFilePathWithinDirectory, isSameRepoFile, toAbsoluteFilePath } from '@/lib/path-utils';
import { findFileRepository } from '@/lib/nestedRepositories';
import { useUIStore } from '@/stores/useUIStore';
import { useGitStore, type NestedRepoDiscovery } from '@/stores/useGitStore';
import type { FilesAPI, GitAPI } from '@/lib/api/types';
import type { TurnSnapshotDiff } from '../turnSnapshotDiff';
import {
  beginChangedFileOpen, createLatestRequestGate, isChangedFileOutsideRepositories, openChangedFileWithoutRepository,
} from '../files/openChangedFileWithoutRepository';

export function useTurnChipNavigation(options: {
  visible: boolean;
  isTurnScope: boolean;
  currentSessionId: string | null;
  turnDiffSettled: boolean;
  lastTurnDiffs: readonly TurnSnapshotDiff[];
  rootDirectory: string | undefined;
  effectiveDirectory: string | undefined;
  rootIsGitRepo: boolean | null;
  repositoriesPending: boolean;
  nestedRepos: NestedRepoDiscovery | undefined;
  repositoryOptions: readonly string[] | undefined;
  files: FilesAPI;
  git: GitAPI;
  reveal: (path: string) => void;
}) {
  const {
    visible, isTurnScope, currentSessionId, turnDiffSettled, lastTurnDiffs, rootDirectory, effectiveDirectory,
    rootIsGitRepo, repositoriesPending, nestedRepos, repositoryOptions, files, git, reveal,
  } = options;
  const pendingTurnDiffFile = useUIStore((state) => state.pendingTurnDiffFile);
  const [gate] = React.useState(createLatestRequestGate);
  const file = pendingTurnDiffFile ? toAbsoluteFilePath(rootDirectory, pendingTurnDiffFile.file) : '';
  const repositories = repositoryOptions ?? [];
  const outsideRepositories = isChangedFileOutsideRepositories(file, { rootDirectory, rootIsGitRepo, nestedRepos, repositories });
  const repository = file ? findFileRepository(file, [
    ...(rootIsGitRepo && rootDirectory ? [rootDirectory] : []),
    ...repositories,
  ]) : null;
  const inProject = isFilePathWithinDirectory(file, rootDirectory);
  const canOpenInProject = Array.isArray(nestedRepos) && inProject;
  const awaitsRepositories = repositoriesPending && inProject;

  React.useLayoutEffect(() => {
    if (!pendingTurnDiffFile || !visible || !isTurnScope) return;
    const ui = useUIStore.getState();
    if (ui.pendingTurnDiffFile !== pendingTurnDiffFile) return;
    if (pendingTurnDiffFile.panelSessionId !== currentSessionId) {
      ui.setPendingTurnDiffFile(null);
      return;
    }
    if (!turnDiffSettled) return;
    const isLatest = beginChangedFileOpen(gate, currentSessionId);
    const stillPending = () => useUIStore.getState().pendingTurnDiffFile === pendingTurnDiffFile;
    const isCurrent = () => isLatest() && stillPending();
    const listed = findRepoFile(file, rootDirectory, lastTurnDiffs.flatMap((diff) => diff.file ?? []));
    if (listed) {
      ui.setPendingTurnDiffFile(null);
      reveal(listed);
      return;
    }
    if (awaitsRepositories) return;
    if (rootDirectory && outsideRepositories) {
      void openChangedFileWithoutRepository(file, rootDirectory, files, isCurrent).then((opened) => {
        if (stillPending() && (opened || isLatest())) ui.setPendingTurnDiffFile(null);
      });
      return gate.cancel;
    }
    const showWorkingChanges = (target = file) => {
      if (!isCurrent()) return;
      ui.setPendingTurnDiffFile(null);
      if (repository && repository !== effectiveDirectory && rootDirectory) {
        useGitStore.getState().selectNestedRepo(rootDirectory, repository);
      }
      ui.setPendingDiffFile(target, false, 'working');
    };
    if (!repository || !rootDirectory || !canOpenInProject) {
      showWorkingChanges();
      return;
    }

    void git.getGitStatus(repository, { mode: 'light', fresh: true }).then(async (status) => {
      if (!isCurrent()) return;
      const matchesPath = (path: string) => isSameRepoFile(file, null, toAbsoluteFilePath(repository, path));
      const listed = status.files.some(({ path }) => matchesPath(path));
      const renamed = listed ? undefined : status.files.find(({ previousPath }) => previousPath && matchesPath(previousPath));
      if (renamed) {
        showWorkingChanges(toAbsoluteFilePath(repository, renamed.path));
        return;
      }
      const inUntrackedFolder = status.files.some(({ path }) => (
        path.endsWith('/') && isFilePathWithinDirectory(file, toAbsoluteFilePath(repository, path))
      ));
      if (!status.current || listed || inUntrackedFolder) {
        showWorkingChanges();
        return;
      }
      const opened = await openChangedFileWithoutRepository(file, rootDirectory, files, isCurrent);
      if (!opened) showWorkingChanges();
      else if (stillPending()) ui.setPendingTurnDiffFile(null);
    }, () => showWorkingChanges());
    return gate.cancel;
  }, [awaitsRepositories, canOpenInProject, currentSessionId, effectiveDirectory, file, files, gate, git, isTurnScope, lastTurnDiffs, outsideRepositories, pendingTurnDiffFile, repository, reveal, rootDirectory, turnDiffSettled, visible]);
}
