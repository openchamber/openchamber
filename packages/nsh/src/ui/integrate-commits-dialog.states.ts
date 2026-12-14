import type { IntegrateConflict } from "@/lib/git/integrateWorktreeCommits";
import type { WorktreeMetadata } from "@/types/worktree";

export const INTEGRATE_FRAME = { width: 800, height: 560 };

export const integrateDirectory = "/work/app";
export const integrateBranches = ["main", "release"];

export const integrateDialogStates = ["empty", "source", "conflicts", "closed"] as const;
export type IntegrateDialogState = (typeof integrateDialogStates)[number];

export const integrateStateOf = (value: string | null | undefined): IntegrateDialogState =>
  integrateDialogStates.find((state) => state === value) ?? "empty";

const worktreeMetadata: WorktreeMetadata = { path: "/work/app-feature", projectDirectory: integrateDirectory, branch: "feature", label: "feature" };

export const integrateSource = { repoRoot: integrateDirectory, sourceBranch: "feature", worktreeMetadata };

export const integrateCommits = [
  { sha: `a1b2c3d${"0".repeat(33)}`, short: "a1b2c3d", subject: "Keep the target branch when the panel is narrow" },
  { sha: `b2c3d4e${"0".repeat(33)}`, short: "b2c3d4e", subject: "Update the documentation" },
  { sha: `c3d4e5f${"0".repeat(33)}`, short: "c3d4e5f", subject: "Fix the branch order" },
];

export function integrateSummaries(shas: readonly string[]) {
  const bySha = new Map(integrateCommits.map((commit) => [commit.sha, commit]));
  return shas.flatMap((sha) => {
    const commit = bySha.get(sha);
    return commit ? [commit] : [];
  });
}

const conflictState = {
  repoRoot: integrateDirectory,
  revision: 1,
  sourceBranch: "hotfix",
  targetBranch: "main",
  targetSha: "0123456",
  pickBase: "1234567",
  commits: ["d4e5f60"],
  skippedCommits: [],
  remainingCommits: ["d4e5f60"],
  currentCommit: "d4e5f60",
};

export const integrateConflicts: readonly IntegrateConflict[] = [
  {
    kind: "conflict",
    state: { ...conflictState, tempWorktreePath: "/work/integrate-open" },
    details: { unmergedFiles: ["src/index.ts", "src/lib/model.ts"], statusPorcelain: "UU src/index.ts\nUU src/lib/model.ts", currentPatchMeta: "", currentPatch: "", diff: "" },
  },
  {
    kind: "conflict",
    state: { ...conflictState, tempWorktreePath: "/work/integrate-settled", finish: { outcome: "published", moved: 1 } },
    details: { unmergedFiles: [], statusPorcelain: "", currentPatchMeta: "", currentPatch: "", diff: "" },
  },
];

export function integrateInputs(state: IntegrateDialogState) {
  return {
    open: state !== "closed",
    source: state === "source" ? integrateSource : null,
    conflicts: state === "conflicts" ? integrateConflicts : [],
  };
}
