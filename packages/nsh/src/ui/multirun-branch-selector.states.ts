export type MultirunBranchSelectorGit = {
  isGitRepo: boolean | null;
  branches: string[] | null;
  isLoadingStatus?: boolean;
  isLoadingBranches?: boolean;
};

export type MultirunBranchSelectorFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  directory: string | null;
  git?: MultirunBranchSelectorGit;
  rootBranch?: string | null;
  defaultBranch?: string;
  props: {
    value: string;
    disabled?: boolean;
    class?: string;
  };
};

const repo: MultirunBranchSelectorGit = {
  isGitRepo: true,
  branches: ["main", "develop", "feature/parallel-runs", "remotes/origin/main", "remotes/origin/release/1.4"],
};

export const LONG_BRANCH = "feature/a-very-long-branch-name-that-keeps-going-past-the-trigger-width-in-a-narrow-frame";

const longRepo: MultirunBranchSelectorGit = {
  isGitRepo: true,
  branches: [
    "main",
    LONG_BRANCH,
    "remotes/origin/main",
  ],
};

export const multirunBranchSelectorStates: readonly MultirunBranchSelectorFixtureState[] = [
  { id: "multirun-branch-selector-base", width: 320, direction: "ltr", directory: "/workspace/fixture-base", git: repo, props: { value: "main" } },
  { id: "multirun-branch-selector-remote", width: 320, direction: "ltr", directory: "/workspace/fixture-remote", git: repo, props: { value: "remotes/origin/release/1.4" } },
  { id: "multirun-branch-selector-placeholder", width: 320, direction: "ltr", directory: "/workspace/fixture-placeholder", git: repo, rootBranch: "develop", defaultBranch: "develop", props: { value: "" } },
  { id: "multirun-branch-selector-local-only", width: 320, direction: "ltr", directory: "/workspace/fixture-local-only", git: { isGitRepo: null, branches: ["master", "feature/local"] }, defaultBranch: "master", props: { value: "deleted-branch" } },
  { id: "multirun-branch-selector-remote-only", width: 320, direction: "ltr", directory: "/workspace/fixture-remote-only", git: { isGitRepo: true, branches: ["remotes/origin/release", "remotes/origin/main"] }, defaultBranch: "remotes/origin/main", props: { value: "" } },
  { id: "multirun-branch-selector-loading", width: 320, direction: "ltr", directory: "/workspace/fixture-loading", git: { isGitRepo: true, branches: null, isLoadingBranches: true }, props: { value: "" } },
  { id: "multirun-branch-selector-loading-status", width: 320, direction: "ltr", directory: "/workspace/fixture-loading-status", git: { ...repo, isGitRepo: null, isLoadingStatus: true }, props: { value: "main" } },
  { id: "multirun-branch-selector-empty", width: 320, direction: "ltr", directory: "/workspace/fixture-empty", git: { isGitRepo: true, branches: [] }, props: { value: "" } },
  { id: "multirun-branch-selector-not-git", width: 320, direction: "ltr", directory: "/workspace/fixture-not-git", git: { isGitRepo: false, branches: null }, props: { value: "" } },
  { id: "multirun-branch-selector-no-directory", width: 320, direction: "ltr", directory: null, props: { value: "" } },
  { id: "multirun-branch-selector-unknown", width: 320, direction: "ltr", directory: "/workspace/fixture-unknown", props: { value: "" } },
  { id: "multirun-branch-selector-disabled", width: 320, direction: "ltr", directory: "/workspace/fixture-disabled", git: repo, props: { value: "", disabled: true } },
  { id: "multirun-branch-selector-full-width", width: 320, direction: "ltr", directory: "/workspace/fixture-full-width", git: repo, props: { value: "develop", class: "w-full" } },
  { id: "multirun-branch-selector-fallback", width: 320, direction: "ltr", directory: "/workspace/fixture-fallback", git: repo, defaultBranch: "main", props: { value: "deleted-branch" } },
  { id: "multirun-branch-selector-long", width: 320, direction: "ltr", directory: "/workspace/fixture-long", git: longRepo, props: { value: LONG_BRANCH } },
  { id: "multirun-branch-selector-narrow", width: 160, direction: "ltr", directory: "/workspace/fixture-narrow", git: longRepo, props: { value: LONG_BRANCH } },
  { id: "multirun-branch-selector-rtl", width: 320, direction: "rtl", directory: "/workspace/fixture-rtl", git: { isGitRepo: false, branches: null }, props: { value: "" } },
];

export function branchOptionsOf(state: MultirunBranchSelectorFixtureState): BranchSelectorState | undefined {
  const git = state.git;
  if (!git) return undefined;
  const all = git.branches ?? [];
  const isLoadingStatus = git.isLoadingStatus === true;
  const isLoadingBranches = git.isLoadingBranches === true;
  const isGitRepo = git.isGitRepo;
  const isLoading = isLoadingStatus || (isGitRepo === true && isLoadingBranches);
  return {
    localBranches: all.filter((branch) => !branch.startsWith("remotes/")).sort(),
    remoteBranches: all.filter((branch) => branch.startsWith("remotes/")).map((branch) => branch.slice("remotes/".length)).sort(),
    isLoading,
    isGitRepository: isGitRepo ?? (!isLoading && git.branches !== null ? true : null),
  };
}
import type { BranchSelectorState } from "./multirun-branch-selector";
