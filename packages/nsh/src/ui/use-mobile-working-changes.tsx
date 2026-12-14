import React from "react";
import type { JSX } from "nsh";

import { settleGitFileReverts } from "@/apps/mobileChangesOperations";
import type { useRepositoryChangeGroups } from "@/components/views/git/useRepositoryChangeGroups";
import type { WorkingChangesGroup } from "@/components/views/git/workingChangeGroups";
import { pathsOf, withPaths, withoutPaths, type RepositoryPaths } from "@/components/views/git/workingEntry";
import type { useNestedGitDirectory } from "@/hooks/useNestedGitDirectory";
import type { ProjectRepositoriesOwner } from "@/hooks/useProjectRepositories";
import type { GitStatus } from "@/lib/api/types";
import { awaitsAutoNestedRepo, repositoryLabel } from "@/lib/nestedRepositories";
import { activatesRepository, type ProjectRepository, type RepositoryFileAction } from "@/lib/projectRepositories";

import { t, translate } from "../lib/i18n";
import { MobileRepositoryListEnd, MobileRepositoryRow } from "./mobile-repository-rows";
import { toast } from "./toast";

type NestedGitDirectory = ReturnType<typeof useNestedGitDirectory>;

export type MobileChangesRepository = NestedGitDirectory & Partial<Omit<ProjectRepositoriesOwner, keyof NestedGitDirectory>>;

export type ChangesPanelExtraRow = { key: string; node: JSX.Element };

export type GroupsArgs = Parameters<typeof useRepositoryChangeGroups>[0];

export type MobileGitOperations = {
  stageGitFile: (directory: string, path: string) => Promise<void>;
  stageGitFiles: (directory: string, paths: string[]) => Promise<void>;
  unstageGitFile: (directory: string, path: string) => Promise<void>;
  unstageGitFiles: (directory: string, paths: string[]) => Promise<void>;
  revertGitFile: (directory: string, path: string, options?: { scope?: "all" | "working" | "unstaged" }) => Promise<void>;
  refresh: (directory: string) => Promise<void>;
};

export type UseMobileWorkingChangesOptions = {
  repository: MobileChangesRepository;
  rootDirectory: string;
  activeDirectory: string;
  activeStatus: GitStatus | null;
  onOpenDiff: (directory: string, path: string, staged: boolean) => void;
  onActivate: (directory: string) => void;
  git: MobileGitOperations;
  useRepositoryChangeGroups: (options: GroupsArgs) => WorkingChangesGroup[];
  staleCleared?: ReadonlySet<string> | null;
  testID?: string;
};

const REVERT_PATHS_CONCURRENCY = 2;
const NO_REPOSITORIES: ProjectRepository[] = [];
const NO_MARKED_PATHS: RepositoryPaths = new Map();
const NONE_REVERTING: ReadonlySet<string> = new Set();

export function useMobileWorkingChanges(options: UseMobileWorkingChangesOptions) {
  const { repository, rootDirectory, activeDirectory, activeStatus, onOpenDiff, onActivate, git } = options;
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
    () => (repository.repositories ?? NO_REPOSITORIES).filter((entry) => entry.read.kind !== "not-repository"),
    [repository.repositories],
  );
  const staleCleared = options.staleCleared ?? null;
  const picksByHand = listed.length > 0 && repository.rootIsGitRepo === false && !listed.some((entry) => entry.directory === activeDirectory)
    && !awaitsAutoNestedRepo({ root: rootDirectory, rootIsGitRepo: repository.rootIsGitRepo, nestedRepos: repository.nestedRepos, nestedRepoSelection: repository.nestedRepoSelection, staleCleared });
  const lists = listed.length > 1 || picksByHand || (repository.discovery?.kind === "failed" && listed.length > 0);
  const single = React.useMemo<ProjectRepository[]>(() => (activeDirectory && activeStatus ? [{
    directory: activeDirectory,
    label: "",
    isRoot: activeDirectory === rootDirectory,
    isActive: true,
    read: { kind: "read" },
    branch: activeStatus.current,
    ahead: activeStatus.ahead,
    behind: activeStatus.behind,
    files: activeStatus.files,
    diffStats: activeStatus.diffStats,
  }] : NO_REPOSITORIES), [activeDirectory, activeStatus, rootDirectory]);
  const shown = lists ? repository.withFiles ?? NO_REPOSITORIES : single;

  const describeResult = React.useCallback((directory: string, message: string): string => {
    const name = lists && activeRef.current !== directory ? listed.find((entry) => entry.directory === directory)?.label : undefined;
    return name ? t("gitView.repositories.resultIn", { message, name }) : message;
  }, [listed, lists]);

  const activateIn = React.useCallback((directory: string) => {
    if (lists && directory !== activeRef.current) onActivate(directory);
  }, [lists, onActivate]);
  const actIn = React.useCallback((directory: string, action: RepositoryFileAction) => {
    if (activatesRepository(action)) activateIn(directory);
  }, [activateIn]);

  const refresh = React.useCallback(async (directory: string) => {
    await git.refresh(directory).catch(() => undefined);
  }, [git]);

  const move = React.useCallback((directory: string, paths: string[], direction: "stage" | "unstage") => {
    if (!directory || paths.length === 0) return;
    actIn(directory, direction);
    void (async () => {
      try {
        if (direction === "stage") {
          if (paths.length > 1) await git.stageGitFiles(directory, paths);
          else await git.stageGitFile(directory, paths[0]);
        } else if (paths.length > 1) await git.unstageGitFiles(directory, paths);
        else await git.unstageGitFile(directory, paths[0]);
        await refresh(directory);
      } catch (error) {
        const fallback = direction === "stage" ? t("gitView.toast.stageFileFailed") : t("gitView.toast.unstageFileFailed");
        toast.error(describeResult(directory, error instanceof Error ? error.message : fallback));
      }
    })();
  }, [actIn, describeResult, git, refresh]);

  const revertFile = React.useCallback((directory: string, path: string) => {
    if (!directory) return;
    actIn(directory, "discard");
    setRevertingPaths((previous) => withPaths(previous, directory, [path]));
    void (async () => {
      try {
        await git.revertGitFile(directory, path, { scope: "unstaged" });
        toast.success(describeResult(directory, t("gitView.toast.revertedFile", { path })));
        await refresh(directory);
      } catch (error) {
        toast.error(describeResult(directory, error instanceof Error ? error.message : t("gitView.toast.revertFailed")));
      } finally {
        setRevertingPaths((previous) => withoutPaths(previous, directory, [path]));
      }
    })();
  }, [actIn, describeResult, git, refresh]);

  const revertAll = React.useCallback(async (paths: string[]) => {
    const directory = activeDirectory;
    if (!directory || paths.length === 0 || revertingRef.current.has(directory)) return;
    const uniquePaths = Array.from(new Set(paths));
    setRevertingEverything((previous) => new Set([...previous, directory]));
    setRevertingPaths((previous) => withPaths(previous, directory, uniquePaths));
    try {
      const result = await settleGitFileReverts(uniquePaths, (path) => git.revertGitFile(directory, path), REVERT_PATHS_CONCURRENCY);
      await refresh(directory);
      const succeeded = uniquePaths.length - result.failures.length;
      if (result.failures.length === 0) {
        toast.success(describeResult(directory, succeeded === 1
          ? t("gitView.toast.revertedFilesSingle", { count: succeeded })
          : t("gitView.toast.revertedFilesPlural", { count: succeeded })));
      } else if (succeeded === 0) {
        toast.error(describeResult(directory, result.failures[0]?.error?.message ?? t("gitView.toast.revertFailed")));
      } else {
        toast.warning(describeResult(directory, succeeded === 1
          ? t("gitView.toast.revertedSomeSingle", { success: succeeded, failed: result.failures.length })
          : t("gitView.toast.revertedSomePlural", { success: succeeded, failed: result.failures.length })));
      }
    } catch (error) {
      toast.error(describeResult(directory, error instanceof Error ? error.message : t("gitView.toast.revertFailed")));
    } finally {
      setRevertingPaths((previous) => withoutPaths(previous, directory, uniquePaths));
      setRevertingEverything((previous) => new Set([...previous].filter((entry) => entry !== directory)));
    }
  }, [activeDirectory, describeResult, git, refresh]);

  const revertingOf = React.useCallback((directory: string) => (
    { paths: pathsOf(revertingPaths, directory), everything: revertingEverything.has(directory) }
  ), [revertingEverything, revertingPaths]);

  const openDiff = React.useCallback((path: string, staged: boolean, directory: string) => {
    activateIn(directory);
    onOpenDiff(directory, path, staged);
  }, [activateIn, onOpenDiff]);

  const groups = options.useRepositoryChangeGroups({ repositories: shown, named: lists, revertingOf, t: translate, onMove: move, onRevertFile: revertFile, onViewDiff: openDiff });

  const { withoutChanges, withoutCleanRead, discovery, refresh: retryRead, retryDiscovery } = repository;
  const rowsFor = React.useCallback((listedGroups: readonly WorkingChangesGroup[], note: JSX.Element) => {
    if (!lists) return null;
    const before = new Map<string, ChangesPanelExtraRow[]>();
    let waiting: ChangesPanelExtraRow[] = [];
    for (const entry of shown) {
      const under = listedGroups.filter((group) => group.repository === entry.directory);
      const shownCount = new Set(under.flatMap((group) => group.entries.map((file) => file.path))).size;
      waiting.push({
        key: `repository:${entry.directory}`,
        node: <MobileRepositoryRow testID={options.testID ? `${options.testID}-repository-${entry.label}` : undefined} repository={entry} shownCount={shownCount} active={entry.directory === activeDirectory} onActivate={onActivate} />,
      });
      const first = under[0];
      if (!first) continue;
      before.set(first.id, waiting);
      waiting = [];
    }
    const unread = (withoutCleanRead ?? NO_REPOSITORIES).filter((entry) => entry.read.kind !== "pending");
    const end = (
      <MobileRepositoryListEnd
        testID={options.testID ? `${options.testID}-end` : undefined}
        clean={withoutChanges ?? NO_REPOSITORIES}
        unread={unread}
        incomplete={discovery?.kind === "listed" && discovery.completeness === "incomplete"}
        discoveryFailed={discovery?.kind === "failed"}
        followsOthers={shown.length > 0 || unread.length > 0}
        activeDirectory={activeDirectory}
        cleanExpanded={cleanOpenIn === rootDirectory}
        onToggleClean={toggleClean}
        onActivate={onActivate}
        onRetry={(directory: string) => retryRead?.(directory)}
        onRetryDiscovery={() => retryDiscovery?.()}
      />
    );
    const after: ChangesPanelExtraRow[] = [...waiting];
    if (note) after.push({ key: "repositories-note", node: note });
    after.push({ key: "repositories-end", node: end });
    return { before, after };
  }, [activeDirectory, cleanOpenIn, discovery, lists, onActivate, options.testID, retryDiscovery, retryRead, rootDirectory, shown, toggleClean, withoutChanges, withoutCleanRead]);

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
