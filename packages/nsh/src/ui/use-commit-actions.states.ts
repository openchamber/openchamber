import type { GitLogEntry } from "@/lib/api/types";

export const COMMIT_ACTIONS_UNIT = "use-commit-actions";
export const COMMIT_ACTIONS_DIRECTORY = "/workspace/project";
export const LONG_BRANCH = "feature/واجهة-المراجعة-المترجمة/quarterly-release-and-compatibility-checks";
export const BRANCH_ERROR = "fatal: a branch with that name already exists";

export const commitEntry: GitLogEntry = {
  hash: "a1b2c3d4e5f678901234567890abcdef123456789",
  date: "",
  message: "",
  refs: "",
  body: "",
  author_name: "",
  author_email: "",
  filesChanged: 0,
  insertions: 0,
  deletions: 0,
  parents: [],
};

export const fixtureActions = [
  { action: "copy", key: "gitView.history.copySha" },
  { action: "branch", key: "gitView.history.actions.createBranch" },
  { action: "checkout", key: "gitView.history.actions.checkout" },
  { action: "cherry-pick", key: "gitView.history.actions.cherryPick" },
  { action: "revert", key: "gitView.history.actions.revert" },
  { action: "soft", key: "gitView.history.actions.resetSoft" },
  { action: "mixed", key: "gitView.history.actions.resetMixed" },
  { action: "hard", key: "gitView.history.actions.resetHard" },
] as const;

type FixtureAction = (typeof fixtureActions)[number]["action"];

export type CommitActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  opens?: Exclude<FixtureAction, "copy">;
  noDirectory?: boolean;
  outcome?: "pending" | "error" | "conflict";
};

const standard = { width: 640, direction: "ltr" } as const;

export const useCommitActionsStates: readonly CommitActionsState[] = [
  { ...standard, id: "use-commit-actions-branch-empty", opens: "branch" },
  { ...standard, id: "use-commit-actions-idle" },
  { ...standard, id: "use-commit-actions-unavailable", noDirectory: true },
  { ...standard, id: "use-commit-actions-checkout", opens: "checkout" },
  { ...standard, id: "use-commit-actions-cherry-pick", opens: "cherry-pick", outcome: "conflict" },
  { ...standard, id: "use-commit-actions-revert", opens: "revert" },
  { ...standard, id: "use-commit-actions-soft", opens: "soft" },
  { ...standard, id: "use-commit-actions-mixed", opens: "mixed" },
  { ...standard, id: "use-commit-actions-hard", opens: "hard" },
  { ...standard, id: "use-commit-actions-pending", opens: "branch", outcome: "pending" },
  { ...standard, id: "use-commit-actions-failure", opens: "branch", outcome: "error" },
  { id: "use-commit-actions-narrow", width: 350, direction: "ltr", opens: "branch" },
  { ...standard, id: "use-commit-actions-rtl", direction: "rtl", opens: "branch" },
];

export function commitActionsState(id: string | undefined) {
  return useCommitActionsStates.find((state) => state.id === id) ?? useCommitActionsStates[0];
}
