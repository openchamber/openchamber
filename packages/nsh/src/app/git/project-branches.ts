import { useEffect } from "react";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useGitBranches, useGitBranchesFetchedAt, useGitLoadingBranches, useGitLoadingStatus, useGitStore, useIsGitRepo } from "@/stores/useGitStore";

import type { BranchSelectorState } from "../../ui/multirun-branch-selector";

export function useProjectBranches(directory: string | null): BranchSelectorState {
  const git = getRegisteredRuntimeAPIs()?.git;
  const branches = useGitBranches(directory);
  const isGitRepo = useIsGitRepo(directory);
  const loadingStatus = useGitLoadingStatus(directory);
  const loadingBranches = useGitLoadingBranches(directory);
  const fetched = useGitBranchesFetchedAt(directory) > 0 && Boolean(branches?.all);
  const fetchStatus = useGitStore((state) => state.fetchStatus);
  const fetchBranches = useGitStore((state) => state.fetchBranches);

  useEffect(() => {
    if (!directory || !git || isGitRepo !== null || loadingStatus) return;
    void fetchStatus(directory, git, { silent: true });
  }, [directory, git, fetchStatus, isGitRepo, loadingStatus]);
  useEffect(() => {
    if (!directory || !git || isGitRepo !== true || fetched) return;
    void fetchBranches(directory, git);
  }, [directory, git, isGitRepo, fetched, fetchBranches]);

  const all = branches?.all ?? [];
  const isLoading = loadingStatus || (isGitRepo === true && loadingBranches);
  return {
    localBranches: all.filter((name) => !name.startsWith("remotes/")).sort(),
    remoteBranches: all.filter((name) => name.startsWith("remotes/")).map((name) => name.slice("remotes/".length)).sort(),
    isLoading,
    isGitRepository: !directory ? null : isGitRepo ?? (!isLoading && branches?.all ? true : null),
  };
}
