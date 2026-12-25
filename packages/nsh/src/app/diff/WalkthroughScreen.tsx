import { signal, untracked } from "nsh";
import React from "react";

import { useComparisonReview } from "@/components/review/useChangeRequestReview";
import { useWalkthroughReview } from "@/components/views/walkthrough/useWalkthroughReview";
import { useWalkthroughReviewedFiles } from "@/components/views/walkthrough/useWalkthroughReviewedFiles";
import { useBranchComparisonBase } from "@/hooks/useBranchComparisonBase";
import { useBranchPullRequestRequest } from "@/hooks/useBranchPullRequestRequest";
import { useCommitComparison } from "@/hooks/useCommitComparison";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useKeybind } from "@/hooks/useKeybind";
import { useNestedGitDirectory } from "@/hooks/useNestedGitDirectory";
import { usePullRequestComparison } from "@/hooks/usePullRequestComparison";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { diffCommentOriginFromTarget } from "@/lib/diffCommentOrigin";
import { useChangeRequestDiffServing, useChangeRequestTerm } from "@/lib/source-control/providers/registry";
import { useRepositoryBinding } from "@/lib/source-control/repository-binding";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";
import { useGitBaseBranchStore } from "@/stores/useGitBaseBranchStore";
import { useGitBranches, useGitStatus, useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";

import { focusedField } from "../../host/focus";
import { useWalkthroughFind } from "../../ported/components/views/walkthrough/useWalkthroughFind";
import { useHook } from "../../state/hooks/use-hook";
import { useInContextPanelHeader } from "../../ui/context-panel-header-slot";
import { dialogOpen } from "../../ui/dialog/open-dialogs";
import { WalkthroughView } from "../../ui/walkthrough-view";
import { useGitFindSearch } from "../git/use-git-find-search";

type ViewProps = Parameters<typeof WalkthroughView>[0];
type CompareInput = Parameters<NonNullable<ViewProps["onCompare"]>>[0];
type ReviewInput = Parameters<NonNullable<ViewProps["onReview"]>>[0];

const setChanged = <T,>(store: { (): T | null; set: (value: T) => void }, value: T) => {
  if (JSON.stringify(untracked(store)) !== JSON.stringify(value)) store.set(value);
};

const WORKING_TREE: WalkthroughTarget = { source: { kind: "working-tree", scope: "all" } };

function useWalkthroughData(root: string, visible: boolean, compare: CompareInput | null, reviewInput: ReviewInput | null, unreviewedOnly: boolean) {
  const { sourceControl, git } = useRuntimeAPIs();
  const panelDirectory = useEffectiveDirectory() ?? root;
  const repository = useNestedGitDirectory(root || null, { enabled: visible, recheckOnOpen: true });
  const directory = repository.gitDirectory ?? root;
  const isGitRepo = useIsGitRepo(repository.gitDirectory || null);
  const requestedTarget = useWalkthroughStore((state) => state.getRequestedTarget(directory));
  const requestTarget = useWalkthroughStore((state) => state.requestTarget);
  const clearRequestedTarget = useWalkthroughStore((state) => state.clearRequestedTarget);
  const status = useGitStatus(directory || null);
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const branches = useGitBranches(directory || null);
  const setBaseOverride = useGitBaseBranchStore((state) => state.setOverride);
  const clearBaseOverride = useGitBaseBranchStore((state) => state.clearOverride);
  const ensureAll = useGitStore((state) => state.ensureAll);
  const ensureNestedRepos = useGitStore((state) => state.ensureNestedRepos);
  const selectNestedRepo = useGitStore((state) => state.selectNestedRepo);
  const binding = useRepositoryBinding(directory, sourceControl);
  React.useEffect(() => {
    if (visible && directory) void ensureAll(directory, git);
  }, [directory, ensureAll, git, visible]);

  const currentBranch = status?.current ?? null;
  const current = compare?.directory === directory ? compare : null;
  const requestedCommitHash = requestedTarget?.source.kind === "commit" ? requestedTarget.source.hash : undefined;
  const commitComparison = useCommitComparison(directory || null, currentBranch, visible && Boolean(current?.commit), requestedCommitHash);
  const remoteNames = React.useMemo(() => new Set(binding.read?.repository.remotes.map((remote) => remote.name) ?? []), [binding.read]);
  const branchComparison = useBranchComparisonBase(directory || null, currentBranch, visible, {
    branches, remoteNames, primaryRemote: binding.contexts[0]?.primaryRemote, readContext: binding.contexts[0] ?? null,
  });
  useBranchPullRequestRequest(directory || null, currentBranch, binding);
  const readContext = binding.contexts[0] ?? null;
  const prComparison = usePullRequestComparison(directory || null, currentBranch, readContext, visible && Boolean(current?.pr),
    requestedTarget?.source.kind === "pr" ? requestedTarget.source : undefined);
  const offersChangeRequests = useChangeRequestDiffServing(readContext?.provider) !== "not-served" && readContext !== null;
  const changeRequestTerm = useChangeRequestTerm(prComparison.provider);
  const comparisonReview = useComparisonReview(prComparison, directory, visible && Boolean(current?.pr));

  const input = reviewInput?.directory === directory ? reviewInput : null;
  const target = input?.target ?? requestedTarget ?? WORKING_TREE;
  const review = useWalkthroughReview({
    directory, target, visible: Boolean(input?.visible), needsSourceSelection: input?.needsSourceSelection ?? true, revision: input?.revision ?? "",
  });
  const reviewedFiles = useWalkthroughReviewedFiles({ directory, source: target.source, result: review.entry.result, view: review.view });
  const renderSideBySide = useUIStore((state) => state.diffLayoutPreference === "side-by-side");
  const findVisible = visible && Boolean(input?.visible && review.view);
  const find = useWalkthroughFind({
    view: review.view, hiddenPaths: unreviewedOnly ? reviewedFiles.reviewedPaths : undefined, renderSideBySide, visible: findVisible,
    selectStop: review.handleSelectStop, markStopActive: review.handleActiveStopChange, useSearch: useGitFindSearch,
  });
  useKeybind("find_in_file", () => findVisible && !focusedField() && !dialogOpen() ? find.claimFind("surface") : false);
  const commentOrigin = React.useMemo(() => diffCommentOriginFromTarget(target, directory), [directory, target]);

  return {
    panelDirectory, repository: { ...repository, isGitRepo }, runtimeKey, currentBranch,
    branches: branches?.all ?? [], defaultBranches: branches?.defaultBranches, readContext,
    branchComparison, commitComparison, prComparison, changeRequestTerm, offersChangeRequests,
    requestedTarget, requestTarget, clearRequestedTarget, review: input ? review : undefined, comparisonReview, reviewedFiles, commentOrigin, commentDirectory: directory, find,
    onSelectRepository: (rootDirectory: string, repo: string) => selectNestedRepo(rootDirectory, repo),
    onRetryDiscovery: (rootDirectory: string) => void ensureNestedRepos(rootDirectory, { force: true }),
    onSelectBase: setBaseOverride,
    onClearBase: clearBaseOverride,
  };
}

export type WalkthroughScreenProps = {
  directory: () => string;
  visible: () => boolean;
  testID?: string;
};

export function WalkthroughScreen(props: WalkthroughScreenProps) {
  const compare = signal<CompareInput | null>(null);
  const reviewInput = signal<ReviewInput | null>(null);
  const unreviewedOnly = signal(false);
  const data = useHook(() => useWalkthroughData(props.directory(), props.visible(), compare(), reviewInput(), unreviewedOnly()));
  const d = () => data();
  const inPanelHeader = useInContextPanelHeader();
  return (
    <WalkthroughView
      testID={props.testID}
      inPanelHeader={inPanelHeader()}
      directory={props.directory()}
      visible={props.visible()}
      panelDirectory={d().panelDirectory}
      repository={d().repository}
      runtimeKey={d().runtimeKey}
      currentBranch={d().currentBranch}
      branches={d().branches}
      defaultBranches={d().defaultBranches}
      readContext={d().readContext}
      branchComparison={d().branchComparison}
      commitComparison={d().commitComparison}
      prComparison={d().prComparison}
      changeRequestTerm={d().changeRequestTerm}
      offersChangeRequests={d().offersChangeRequests}
      requestedTarget={d().requestedTarget}
      requestTarget={d().requestTarget}
      clearRequestedTarget={d().clearRequestedTarget}
      review={d().review}
      comparisonReview={d().comparisonReview}
      reviewedFiles={d().reviewedFiles}
      commentOrigin={d().commentOrigin}
      commentDirectory={d().commentDirectory}
      find={d().find}
      showReviewedFiles={(show: boolean) => unreviewedOnly.set(!show)}
      onCompare={(input: CompareInput) => setChanged(compare, input)}
      onReview={(input: ReviewInput) => setChanged(reviewInput, input)}
      onSelectRepository={d().onSelectRepository}
      onRetryDiscovery={d().onRetryDiscovery}
      onSelectBase={d().onSelectBase}
      onClearBase={d().onClearBase}
    />
  );
}
