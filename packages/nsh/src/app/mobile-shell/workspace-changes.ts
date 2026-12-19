import React from "react";

import { commitRequestRepository, commitRequestShown } from "@/apps/mobileChangesCommitRequest";
import type { ComparisonDiff, MobileDiffData } from "@/apps/MobileDiffDetail";
import { useMobileChangesReview, useMobileTurnFiles } from "@/apps/useMobileChangesReview";
import { useComparisonReview } from "@/components/review/useChangeRequestReview";
import { branchPathRevisions, isBranchScopeDefinitelyUnavailable, useRangeKeyedCache } from "@/components/views/branchDiffScope";
import { FULL_CONTEXT_DIFF_LINES } from "@/components/views/diffView/diffContextLines";
import { isStagedStatusFile, isWorkingStatusFile } from "@/components/views/diffView/diffData";
import { isDocumentVersions } from "@/components/views/files/documentVersions";
import {
  beginChangedFileOpen, createLatestRequestGate, openChangedFileWithoutRepository,
} from "@/components/views/files/openChangedFileWithoutRepository";
import { useRepositoryChangeGroups } from "@/components/views/git/useRepositoryChangeGroups";
import { useLastTurnDiff } from "@/components/views/useLastTurnDiff";
import { useBranchComparisonBase } from "@/hooks/useBranchComparisonBase";
import { useBranchPullRequestRequest } from "@/hooks/useBranchPullRequestRequest";
import { useGitComparison } from "@/hooks/useGitComparison";
import type { GitComparisonSource } from "@/hooks/useGitComparison";
import { readDirectoryStatus } from "@/hooks/useMobileChangedFileOpen";
import { useMobileChangesCommentNavigation } from "@/hooks/useMobileChangesCommentNavigation";
import { LIST_ROUTE, useMobileChangesNavigation } from "@/hooks/useMobileChangesNavigation";
import { usePullRequestComparison } from "@/hooks/usePullRequestComparison";
import { useRequestedCommitComparison } from "@/hooks/useRequestedCommitComparison";
import { useCommentJumpComparison } from "@/hooks/useReviewScopeCommentJump";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { fileDiffFromPatch, isBinaryPatch } from "@/lib/diff/patchFileDiff";
import { diffCommentOriginFromSource } from "@/lib/diffCommentOrigin";
import { useI18n } from "@/lib/i18n";
import { findFileRepository } from "@/lib/nestedRepositories";
import { isFilePathWithinDirectory, isSameRepoFile, toAbsoluteFilePath } from "@/lib/path-utils";
import { normalizePath } from "@/lib/pathNormalization";
import { useChangeRequestTerm } from "@/lib/source-control/providers/registry";
import { useRepositoryBinding } from "@/lib/source-control/repository-binding";
import { isOfficePreviewFile } from "@/lib/toolHelpers";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";
import { useGitBaseBranchStore } from "@/stores/useGitBaseBranchStore";
import { useGitBranches, useGitStatus, useGitStore, useIsGitRepo, useStaleClearedSelections } from "@/stores/useGitStore";
import { usePullRequestSelectionStore } from "@/stores/usePullRequestSelectionStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { MobileChangesSurfaceProps } from "../../ui/mobile-changes-surface";
import type { MobileDiffDetailProps } from "../../ui/mobile-diff-detail";
import { toast } from "../../ui/toast";
import { useMobileWorkingChanges } from "../../ui/use-mobile-working-changes";
import type { MobileChangesRepository, MobileGitOperations } from "../../ui/use-mobile-working-changes";

type ChangesInput = Pick<MobileChangesSurfaceProps, "initialDiff" | "initialCommit"> & {
  rootDirectory: string;
  repository: MobileChangesRepository;
  visible: boolean;
  closing: boolean;
  operations: MobileGitOperations;
  onActivate: (directory: string) => void;
  openFiles: () => void;
};
type ExpansionRequest = Parameters<NonNullable<MobileDiffDetailProps["onExpandContextRequest"]>>[0];

const LOADING: ComparisonDiff = { status: "loading" };
const switchedCommits = new WeakSet<object>();
const takenCommits = new WeakSet<object>();

const closestRepoFile = (file: string, directory: string, listed: readonly (string | undefined)[]): string | undefined => listed
  .filter((path): path is string => isSameRepoFile(file, directory, path))
  .sort((a, b) => a.length - b.length)[0];

export const workingDiffKey = (path: string, staged: boolean) => staged ? `${path}\u0000staged` : path;

export function useWorkspaceChanges(input: ChangesInput) {
  const { rootDirectory, repository, visible, closing, initialDiff, initialCommit, operations, onActivate, openFiles } = input;
  const { t } = useI18n();
  const { git, files, sourceControl } = useRuntimeAPIs();
  const { rootIsGitRepo, gitDirectory, nestedRepos, repositoryOptions, repositoriesKnown } = repository;
  const currentDirectory = gitDirectory ?? rootDirectory;
  const status = useGitStatus(currentDirectory || null);
  const branches = useGitBranches(currentDirectory || null);
  const isGitRepo = useIsGitRepo(currentDirectory || null);
  const staleCleared = useStaleClearedSelections(rootDirectory || null);
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const selectNestedRepo = useGitStore((state) => state.selectNestedRepo);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const ownerKey = JSON.stringify([runtimeKey, rootDirectory]);
  const {
    navigation, setNavigation, turnFileRequest, setTurnFileRequest, showWorkingList, mode, route, changeMode, setRoute, turnFileStatusReadRef,
  } = useMobileChangesNavigation({ ownerKey, initialDiff, visible: visible && !closing });

  React.useEffect(() => {
    if (!initialCommit || !rootDirectory || switchedCommits.has(initialCommit)) return;
    switchedCommits.add(initialCommit);
    const target = commitRequestRepository(rootDirectory, initialCommit);
    if (!target) return;
    usePullRequestSelectionStore.getState().clearChangesRepository(rootDirectory);
    selectNestedRepo(rootDirectory, target);
  }, [initialCommit, rootDirectory, selectNestedRepo]);
  React.useEffect(() => {
    if (!initialCommit || takenCommits.has(initialCommit) || !commitRequestShown(currentDirectory, initialCommit)) return;
    takenCommits.add(initialCommit);
    setTurnFileRequest(null);
    setNavigation({ ownerKey, mode: "commit", route: LIST_ROUTE });
  }, [currentDirectory, initialCommit, ownerKey, setNavigation, setTurnFileRequest]);
  React.useEffect(() => {
    if (turnFileRequest?.step !== "open") return;
    const folder = turnFileRequest.directory || rootDirectory;
    const gate = createLatestRequestGate();
    const isCurrent = beginChangedFileOpen(gate, turnFileRequest.panelSessionId);
    void openChangedFileWithoutRepository(toAbsoluteFilePath(folder, turnFileRequest.file), folder, files, isCurrent).then((opened) => {
      if (!isCurrent()) return;
      if (!opened) return showWorkingList();
      setTurnFileRequest(null);
      openFiles();
    });
    return () => gate.cancel();
  }, [files, openFiles, rootDirectory, setTurnFileRequest, showWorkingList, turnFileRequest]);

  const currentBranch = status?.current ?? null;
  const reading = visible && isGitRepo === true;
  const commentJump = useCommentJumpComparison({ takeFrom: rootDirectory, visible, scope: mode, directory: currentDirectory, branch: currentBranch });
  const { commitComparison, selectedCommitHash, chooseCommit } = useRequestedCommitComparison({
    directory: currentDirectory || null, branch: currentBranch, enabled: reading && mode === "commit", requestedHash: commentJump.commitHash,
  });

  const activateRepository = React.useCallback((directory: string) => {
    if (!rootDirectory) return;
    setTurnFileRequest(null);
    onActivate(directory);
  }, [onActivate, rootDirectory, setTurnFileRequest]);
  const openWorkingDiff = React.useCallback((directory: string, path: string, staged: boolean) => {
    setRoute({ type: "diff", repository: directory, path, staged });
  }, [setRoute]);
  const working = useMobileWorkingChanges({
    repository, rootDirectory, activeDirectory: currentDirectory, activeStatus: status, onOpenDiff: openWorkingDiff, onActivate: activateRepository,
    git: operations, useRepositoryChangeGroups, staleCleared,
  });

  const binding = useRepositoryBinding(currentDirectory || null, sourceControl);
  const remoteNames = React.useMemo(() => new Set(binding.read?.repository.remotes.map((remote) => remote.name) ?? []), [binding.read]);
  const branchComparison = useBranchComparisonBase(currentDirectory || null, currentBranch, reading, {
    branches, remoteNames, primaryRemote: binding.contexts[0]?.primaryRemote, readContext: binding.contexts[0] ?? null,
  }, commentJump.branchBase);
  useBranchPullRequestRequest(reading ? currentDirectory || null : null, reading ? currentBranch : null, binding);
  const branchUnavailable = isGitRepo === false
    || isBranchScopeDefinitelyUnavailable(currentBranch, branchComparison.base, status !== null, branchComparison.resolved);

  const requestedPr = usePullRequestSelectionStore((state) => (rootDirectory ? state.diffRequests.get(rootDirectory) : undefined));
  React.useEffect(() => {
    if (requestedPr) setNavigation({ ownerKey, mode: "pr", route: LIST_ROUTE });
  }, [ownerKey, requestedPr, setNavigation]);
  const prComparison = usePullRequestComparison(currentDirectory || null, currentBranch, binding.contexts[0] ?? null, reading && mode === "pr", requestedPr);
  const changeRequestTerm = useChangeRequestTerm(prComparison.provider);
  const selectedPr = prComparison.selectedSource;
  React.useEffect(() => {
    if (!rootDirectory || !requestedPr || !status || selectedPr !== requestedPr) return;
    usePullRequestSelectionStore.getState().settleDiffRequest(rootDirectory, requestedPr);
  }, [requestedPr, rootDirectory, selectedPr, status]);

  const selectedTurn = mode === "turn" && navigation.ownerKey === ownerKey ? navigation : null;
  const turnSessionId = selectedTurn?.turnSessionId ?? currentSessionId;
  const turnDirectory = normalizePath(selectedTurn?.turnDirectory ?? null) ?? rootDirectory;
  const turn = useLastTurnDiff(turnSessionId, turnDirectory || undefined, { enabled: visible && mode === "turn", live: true, from: selectedTurn?.turnId });
  const { files: turnFiles, data: turnDiffData } = useMobileTurnFiles(turn.diffs);

  const comparisonSource = React.useMemo<GitComparisonSource | null>(() => {
    if (mode === "pr") return prComparison.diffUnavailable ? null : selectedPr;
    if (mode === "branch" && currentBranch && branchComparison.base) return { kind: "branch", baseRef: branchComparison.base, headRef: currentBranch };
    if (mode === "commit" && selectedCommitHash) return { kind: "commit", hash: selectedCommitHash };
    return null;
  }, [branchComparison.base, currentBranch, mode, prComparison.diffUnavailable, selectedCommitHash, selectedPr]);
  const comparisonRevision = mode === "branch" ? branchComparison.revision : "";
  const selectedPrHead = selectedPr ? prComparison.prs.find((pr) => pr.number === selectedPr.number)?.headSha : undefined;
  const commentOrigin = React.useMemo(
    () => diffCommentOriginFromSource(comparisonSource, { provider: prComparison.provider, revision: selectedPrHead }, currentDirectory),
    [comparisonSource, currentDirectory, prComparison.provider, selectedPrHead],
  );
  const comparisonReview = useComparisonReview(prComparison, currentDirectory, visible && mode === "pr");
  const comparison = useGitComparison(
    currentDirectory || null, comparisonSource, reading, comparisonRevision, prComparison.readContext, prComparison.provider,
  );
  const { fetchDiff, fetchFullFile, fetchVersions } = comparison;
  const comparisonFiles = React.useMemo(
    () => comparison.files ? [...comparison.files].sort((a, b) => a.path.localeCompare(b.path)) : null,
    [comparison.files],
  );
  const openCommentFile = React.useCallback((path: string, sourceKey: string) => setRoute({ type: "comparison", path, sourceKey }), [setRoute]);
  const comments = useMobileChangesCommentNavigation({
    jump: commentJump.jump, done: commentJump.done, leave: commentJump.leave, ownerKey, currentDirectory, mode, branch: currentBranch,
    branchBaseMissing: branchComparison.shownBaseMissing,
    comparisonKey: comparison.key, comparisonFiles: comparison.files, comparisonError: comparison.error,
    commentOrigin, openComparison: changeMode, openComparisonFile: openCommentFile,
  });

  const activePath = route.type === "comparison" && route.sourceKey === comparison.key ? route.path : null;
  const [retryCount, setRetryCount] = React.useState(0);
  const readDiff = React.useCallback(async (path: string): Promise<ComparisonDiff> => {
    try {
      if (isOfficePreviewFile(path)) {
        const versions = await fetchVersions(path);
        return { status: "ready", diff: isDocumentVersions(versions.original, versions.modified) ? versions : { original: "", modified: "", isBinary: true } };
      }
      const { diff: patch } = await fetchDiff(path);
      const diff: MobileDiffData = { original: "", modified: "", isBinary: isBinaryPatch(patch) };
      if (!diff.isBinary) diff.fileDiff = fileDiffFromPatch(path, patch);
      return { status: "ready", diff };
    } catch (error) {
      return { status: "error", message: error instanceof Error ? error.message : t("diffView.state.failedToLoadDiff") };
    }
  }, [fetchDiff, fetchVersions, t]);
  const pathRevisions = React.useMemo(
    () => mode === "branch" ? branchPathRevisions(comparison.files, comparisonRevision) : undefined,
    [comparison.files, comparisonRevision, mode],
  );
  const diffs = useRangeKeyedCache<ComparisonDiff>(
    comparison.files ? (mode === "pr" ? JSON.stringify([comparison.key, comparison.revision]) : comparison.key) : null,
    visible && activePath ? activePath : "",
    visible ? readDiff : null,
    LOADING,
    JSON.stringify([mode === "pr" ? comparison.revision : 0, retryCount]),
    pathRevisions,
  );
  const activeDiff = activePath ? diffs.get(activePath) ?? LOADING : null;
  const [expansion, setExpansion] = React.useState<{ source: ComparisonDiff; request: ExpansionRequest } | null>(null);
  const [full, setFull] = React.useState<{ source: ComparisonDiff; diff: MobileDiffData } | null>(null);
  const pendingExpansion = expansion && expansion.source === activeDiff ? expansion.request : null;
  const fullDiff = full && full.source === activeDiff ? full.diff : null;
  const { commentFullContextPath } = comments;
  React.useEffect(() => {
    const wanted = pendingExpansion !== null || commentFullContextPath === activePath;
    if (!wanted || !activePath || activeDiff?.status !== "ready" || fullDiff) return;
    let cancelled = false;
    const read = async (): Promise<MobileDiffData> => {
      if (mode === "pr") return fetchFullFile(activePath);
      const { diff: patch } = await fetchDiff(activePath, FULL_CONTEXT_DIFF_LINES);
      return { original: "", modified: "", fileDiff: fileDiffFromPatch(activePath, patch, { complete: true }) };
    };
    void read().then((diff) => {
      if (!cancelled) setFull({ source: activeDiff, diff });
    }, (error) => {
      if (cancelled) return;
      toast.error(error instanceof Error ? error.message : t("diffView.state.failedToLoadDiff"));
      setExpansion(null);
    });
    return () => { cancelled = true; };
  }, [activeDiff, activePath, commentFullContextPath, fetchDiff, fetchFullFile, fullDiff, mode, pendingExpansion, t]);

  React.useEffect(() => {
    if (mode === "branch" && branchUnavailable) changeMode("working");
  }, [branchUnavailable, changeMode, mode]);
  React.useEffect(() => {
    setNavigation((current) => current.ownerKey === ownerKey && current.route.type === "comparison" && current.route.sourceKey !== comparison.key
      ? { ...current, route: LIST_ROUTE }
      : current);
  }, [comparison.key, ownerKey, setNavigation]);

  const repositoryDirectories = React.useMemo(
    () => [...(rootIsGitRepo && rootDirectory ? [rootDirectory] : []), ...(repositoryOptions ?? [])],
    [repositoryOptions, rootDirectory, rootIsGitRepo],
  );
  React.useEffect(() => {
    if (!turnFileRequest || !visible || turnFileRequest.origin !== initialDiff) return;
    const { step, origin } = turnFileRequest;
    if (turnFileRequest.panelSessionId !== currentSessionId || (step === "turn" && turnFileRequest.sessionId !== turnSessionId)
      || route.type !== "list" || (mode !== "turn" && (step === "turn" || mode !== "working"))) {
      setTurnFileRequest(null);
      return;
    }
    const sessionFolder = turnFileRequest.directory || rootDirectory;
    const file = toAbsoluteFilePath(sessionFolder, turnFileRequest.file);
    if (step === "turn") {
      if (!turn.settled) return;
      const inTurn = closestRepoFile(file, turnDirectory, turn.diffs.map((diff) => diff.file));
      if (!inTurn) return setTurnFileRequest({ ...turnFileRequest, step: "changes" });
      setTurnFileRequest(null);
      setNavigation({
        ownerKey, mode: "turn", route: { type: "turn", path: inTurn },
        turnId: turnFileRequest.turnId, turnSessionId: turnFileRequest.sessionId, turnDirectory: turnFileRequest.directory,
      });
      return;
    }
    if (step === "open" || !repositoriesKnown || !currentDirectory) return;
    const holder = findFileRepository(file, repositoryDirectories);
    if (!holder && rootIsGitRepo === false && nestedRepos === null) return showWorkingList();
    if (holder && holder !== currentDirectory) {
      if (turnFileRequest.picked) return showWorkingList();
      setTurnFileRequest({ ...turnFileRequest, picked: true });
      usePullRequestSelectionStore.getState().clearChangesRepository(rootDirectory);
      selectNestedRepo(rootDirectory, holder);
      return;
    }
    if (turnFileRequest.statusReadFor !== currentDirectory) {
      if (turnFileStatusReadRef.current?.origin === origin && turnFileStatusReadRef.current.directory === currentDirectory) return;
      turnFileStatusReadRef.current = { origin, directory: currentDirectory };
      void readDirectoryStatus(currentDirectory, git).then((read) => {
        setTurnFileRequest((current) => current?.origin === origin ? { ...current, statusReadFor: currentDirectory, statusReadFailed: !read } : current);
      });
      return;
    }
    const changed = status?.files ?? [];
    const listed = turnFileRequest.statusReadFailed ? undefined : closestRepoFile(file, currentDirectory, changed.map((entry) => entry.path));
    const entry = changed.find((candidate) => candidate.path === listed);
    if (!entry && !turnFileRequest.statusReadFailed && isFilePathWithinDirectory(file, sessionFolder)) {
      setTurnFileRequest({ ...turnFileRequest, step: "open" });
      return;
    }
    showWorkingList();
    if (entry) setNavigation({
      ownerKey, mode: "working",
      route: { type: "diff", repository: currentDirectory, path: entry.path, staged: isStagedStatusFile(entry) && !isWorkingStatusFile(entry) },
    });
  }, [
    currentDirectory, currentSessionId, git, initialDiff, mode, nestedRepos, ownerKey, repositoriesKnown, repositoryDirectories, rootDirectory, rootIsGitRepo,
    route.type, selectNestedRepo, setNavigation, setTurnFileRequest, showWorkingList, status?.files, turn.diffs, turn.settled, turnDirectory, turnFileRequest,
    turnFileStatusReadRef, turnSessionId, visible,
  ]);

  const walkthroughTarget = React.useMemo<WalkthroughTarget | null>(() => {
    if (mode === "working") return status?.files?.length ? { source: { kind: "working-tree", scope: "all" } } : null;
    if (!comparisonSource || !comparisonFiles?.length) return null;
    if (comparisonSource.kind === "pr") return prComparison.readContext ? { source: comparisonSource, context: prComparison.readContext } : null;
    return { source: comparisonSource };
  }, [comparisonFiles, comparisonSource, mode, prComparison.readContext, status?.files?.length]);

  const selectedDiff = useGitStore((state) => route.type === "diff"
    ? state.directories.get(route.repository ?? currentDirectory)?.diffCache.get(workingDiffKey(route.path, route.staged)) ?? null
    : null);
  const review = useMobileChangesReview({
    runtimeKey, mode, groups: working.groups, selectedDiff, setRoute, clearCommentTargets: comments.clearCommentTargets,
    openWorkingFile: (entry) => working.openDiff(entry.path, entry.section === "staged", entry.repository),
    comparison: {
      files: mode === "turn" ? turnFiles : comparisonFiles, key: comparison.key, activeDiffScope: mode,
      directory: mode === "working" ? null : mode === "turn" ? turnDirectory : currentDirectory,
      filesReady: mode === "turn" ? turn.loaded : comparisonFiles !== null,
      qualifiedBranchBase: branchComparison.base, currentBranch, selectedCommitHash, selectedPr,
      turnSessionId, turnId: selectedTurn?.turnId, comparisonFiles: comparison.files, lastTurnDiffData: turnDiffData,
    },
  });

  return {
    navigation: {
      mode, route, turnId: navigation.ownerKey === ownerKey ? navigation.turnId : undefined, turnPending: turnFileRequest !== null,
      unreviewedOnly: review.unreviewedOnly, setUnreviewedOnly: review.setUnreviewedOnly,
      changeMode, setRoute,
    },
    detail: {
      diff: activeDiff ?? LOADING, full: fullDiff, expansion: pendingExpansion,
      expand: (request: ExpansionRequest) => { if (activeDiff) setExpansion({ source: activeDiff, request }); },
      retry: () => {
        if (comparison.error) void comparison.refresh();
        setRetryCount((value) => value + 1);
      },
    },
    working, review, turn, turnFiles, turnDiffData, turnSessionId, comparison, comparisonFiles, comparisonRevision, commentOrigin, comparisonReview,
    walkthroughTarget, prComparison, selectedPr, changeRequestTerm, activePath,
    comments,
    branchBase: {
      branches: branches?.all ?? [], defaultBranches: branches?.defaultBranches, primaryRemote: binding.contexts[0]?.primaryRemote, currentBranch,
      base: branchComparison.base, automatic: branchComparison.source !== "chosen", resolved: branchComparison.resolved, unavailable: branchUnavailable,
      onSelect: (base: string) => {
        commentJump.leave();
        if (currentBranch) useGitBaseBranchStore.getState().setOverride(currentDirectory, currentBranch, base);
      },
      onSelectAutomatic: () => {
        commentJump.leave();
        if (currentBranch) useGitBaseBranchStore.getState().clearOverride(currentDirectory, currentBranch);
      },
    },
    commitBase: {
      commits: commitComparison.commits, selectedHash: selectedCommitHash, loading: commitComparison.loading, error: commitComparison.error,
      onSelect: (commit: Parameters<typeof chooseCommit>[0]) => { commentJump.done(); chooseCommit(commit); },
      onRefresh: () => void commitComparison.refresh(),
    },
  };
}

export type WorkspaceChanges = ReturnType<typeof useWorkspaceChanges>;
