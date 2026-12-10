import type { SubmoduleDiffSummaryProps } from "./submodule-diff-summary";

type SubmoduleDiffSummaryCase = Pick<SubmoduleDiffSummaryProps, "staged" | "state"> & { id: string };

const clean = {
  headCommit: "1a2b3c4d5e6f78901a2b3c4d5e6f78901a2b3c4d",
  indexCommit: "2b3c4d5e6f78901a2b3c4d5e6f78901a2b3c4d5e",
  worktreeCommit: "3c4d5e6f78901a2b3c4d5e6f78901a2b3c4d5e6f",
  hasTrackedChanges: false,
  hasUntrackedFiles: false,
  hasConflict: false,
};

const dirty = { ...clean, hasTrackedChanges: true, hasUntrackedFiles: true };

export const submoduleDiffSummaryStates: SubmoduleDiffSummaryCase[] = [
  { id: "submodule-staged-changed", staged: true, state: dirty },
  { id: "submodule-unstaged-changed", staged: false, state: dirty },
  { id: "submodule-conflict", staged: false, state: { ...clean, hasConflict: true } },
  { id: "submodule-unchanged", staged: false, state: { ...clean, worktreeCommit: clean.indexCommit } },
  { id: "submodule-added", staged: true, state: { ...clean, headCommit: null } },
  { id: "submodule-removed", staged: true, state: { ...clean, indexCommit: null } },
  { id: "submodule-not-checked-out", staged: false, state: { ...clean, worktreeCommit: null } },
  { id: "submodule-no-commits", staged: false, state: { ...clean, indexCommit: null, worktreeCommit: null } },
  {
    id: "submodule-tracked-only",
    staged: false,
    state: { ...clean, indexCommit: null, worktreeCommit: null, hasTrackedChanges: true },
  },
  {
    id: "submodule-untracked-only",
    staged: false,
    state: { ...clean, worktreeCommit: clean.indexCommit, hasUntrackedFiles: true },
  },
];
