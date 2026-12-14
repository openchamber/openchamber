import type { ReferencePickerSelection } from "@/components/references/referencePickerItems";
import type { GitBranch, SourceControlReadContext } from "@/lib/api/types";
import type { InstalledGuest } from "@/lib/guests/types";

export const WORKTREE_ID = "new-worktree-dialog";
export const WORKTREE_PROJECT = { id: "worktree-fixture", path: "/workspace/worktree-fixture" };
export const WORKTREE_PATH = "/workspace/worktree-fixture-copy";
export const WORKTREE_GUEST: InstalledGuest = {
  id: "fixture-board", name: "Project Board", icon: "window", pageEntry: "index.html", attach: "dialog", enabled: true,
  capabilities: { requested: [], granted: [] },
};
export const WORKTREE_BRANCHES: GitBranch = {
  all: ["main", "feature/one", "remotes/origin/main"], current: "main", branches: {},
  defaultBranches: { origin: "main" },
};
const common = {
  body: "", bodyTruncated: false, createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
  sourceRepo: { owner: "tools", repo: "app", source: "origin" }, state: "open",
} as const;

function issue(url: string, kind: "issue" | "discussion" = "issue"): ReferencePickerSelection {
  const summary = { ...common, labels: [], provider: "github", number: 7, title: "Started from the board", url };
  return {
    source: "repository", includeDiff: false,
    reference: kind === "issue" ? { ...summary, kind }
      : { ...summary, kind, answered: null, upvotes: 0, locked: false, category: { name: "General", emoji: null, answerable: true } },
  };
}

const tracked: ReferencePickerSelection = {
  source: "tracker", provider: "linear", item: {
    provider: "linear", id: "eng12", identifier: "ENG-12", title: "Fix the login screen", url: "https://linear.app/workspace/issue/ENG-12",
    state: { id: "active", name: "In Progress", category: "in-progress" },
  },
};
const change: ReferencePickerSelection = {
  source: "repository", includeDiff: true,
  reference: {
    ...common, labels: [], kind: "pull", provider: "review-host", number: 1234, title: "A change",
    url: "https://review.example.test/c/tools/app/+/1234", draft: false, head: "refs/changes/34/1234/5", base: "main", headSha: "a".repeat(40), headRepo: null,
  },
};
export function worktreeContext(provider: string): SourceControlReadContext {
  return { provider, instance: provider === "review-host" ? "https://review.example.test" : "github.com", directory: WORKTREE_PROJECT.path, repositoryId: "repo", accountId: "fixture-account", bindingRevision: 1, primaryRemote: "origin" };
}
export type WorktreeFixture = {
  name: string;
  selection?: ReferencePickerSelection;
  mobile?: boolean;
  rtl?: boolean;
  closed?: boolean;
  offline?: boolean;
  loading?: boolean;
  command?: boolean;
  keepCreating?: boolean;
  validationError?: boolean;
  busyBranch?: boolean;
  createError?: boolean;
  trusted?: boolean;
  sourceBranch?: string;
};
export const worktreeStates: readonly WorktreeFixture[] = [
  { name: "desktop" },
  { name: "closed", closed: true },
  { name: "mobile", mobile: true },
  { name: "offline", offline: true },
  { name: "branches-loading", loading: true },
  { name: "stacked", sourceBranch: "a-very-long-parent-branch-name-used-for-the-stacked-worktree" },
  { name: "issue", selection: issue("https://github.com/tools/app/issues/7") },
  { name: "discussion", selection: issue("https://github.com/tools/app/discussions/7", "discussion") },
  { name: "app-link", selection: issue("obsidian://open?vault=Work&file=Planning") },
  { name: "tracker", selection: tracked },
  { name: "guest" },
  { name: "change", selection: change },
  { name: "change-in-use", selection: change, busyBranch: true },
  { name: "command-running", command: true, keepCreating: true },
  { name: "creating", keepCreating: true },
  { name: "validation-error", validationError: true },
  { name: "create-error", createError: true },
  { name: "contributor-trust", selection: change, trusted: true },
  { name: "narrow-rtl", mobile: true, rtl: true },
];
