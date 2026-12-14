import type { DiffScope, FileEntry } from "@/components/views/diffView/types";
import type { ChangeRequest } from "@/lib/source-control/types";

type Content =
  | "ready" | "loading-repository" | "not-git" | "git-unreadable"
  | "pr-unavailable" | "pr-picker" | "pr-loading" | "pr-error" | "loading-diff"
  | "commit-empty" | "comparison-error"
  | "resolving-base" | "no-base" | "branch-error" | "loading-branch-files"
  | "turn-error" | "loading-turn";

type State = {
  id: string;
  scope?: DiffScope;
  content?: Content;
  directory?: string | null;
  noFiles?: boolean;
  reviewed?: boolean;
  tree?: boolean;
  narrow?: boolean;
  rtl?: boolean;
  foreign?: boolean;
};

export const DIFF_DIRECTORY = "/repo";
export const DIFF_BASE = "refs/heads/main";
export const DIFF_ERROR = "The fixture data is unavailable.";
export const DIFF_PR: ChangeRequest = {
  provider: "github",
  instance: "github.com",
  id: "team/project#17",
  number: 17,
  title: "PR 17",
  project: { provider: "github", instance: "github.com", id: "team/project", owner: "team", name: "project", url: "https://github.com/team/project" },
  url: "https://github.com/team/project/pull/17",
  state: "open",
  draft: false,
  base: "main",
  head: "feature",
};

export const diffFixtureFiles: FileEntry[] = [
  { path: "src/main.ts", index: " ", working_dir: "M", insertions: 1, deletions: 1, isNew: false },
  { path: "src/other.ts", index: "M", working_dir: " ", insertions: 1, deletions: 0, isNew: false },
];

export const diffViewStates: readonly State[] = [
  { id: "working" },
  { id: "tree", tree: true },
  { id: "reviewed", reviewed: true },
  { id: "narrow-rtl", narrow: true, rtl: true },
  { id: "missing-directory", directory: null, noFiles: true },
  { id: "not-git", content: "not-git", noFiles: true },
  { id: "unreadable", content: "git-unreadable", noFiles: true },
  { id: "loading-repository", content: "loading-repository", noFiles: true },
  { id: "working-clean", noFiles: true },
  { id: "pr-unavailable", scope: "pr", content: "pr-unavailable", foreign: true, noFiles: true },
  { id: "pr-picker", scope: "pr", content: "pr-picker", noFiles: true },
  { id: "pr-loading", scope: "pr", content: "pr-loading", noFiles: true },
  { id: "pr-error", scope: "pr", content: "pr-error", noFiles: true },
  { id: "pr-diff-loading", scope: "pr", content: "loading-diff", noFiles: true },
  { id: "pr-empty-diff", scope: "pr", noFiles: true },
  { id: "commit-empty", scope: "commit", content: "commit-empty", noFiles: true },
  { id: "commit-error", scope: "commit", content: "comparison-error", noFiles: true },
  { id: "commit-loading", scope: "commit", content: "loading-diff", noFiles: true },
  { id: "commit-clean", scope: "commit", noFiles: true },
  { id: "branch-base-loading", scope: "branch", content: "resolving-base", noFiles: true },
  { id: "branch-no-base", scope: "branch", content: "no-base", noFiles: true },
  { id: "branch-error", scope: "branch", content: "branch-error", noFiles: true },
  { id: "branch-loading", scope: "branch", content: "loading-branch-files", noFiles: true },
  { id: "branch-clean", scope: "branch", noFiles: true },
  { id: "turn-error", scope: "turn", content: "turn-error", noFiles: true },
  { id: "turn-loading", scope: "turn", content: "loading-turn", noFiles: true },
  { id: "turn-clean", scope: "turn", noFiles: true },
];

export const diffViewCase = (id: string) => diffViewStates.find((state) => state.id === id) ?? diffViewStates[0];
