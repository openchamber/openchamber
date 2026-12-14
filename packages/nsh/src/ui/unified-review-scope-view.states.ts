import type { GitLogEntry, GitStatus } from "@/lib/api/types";
import type { ChangeRequest, SourceControlReadContext } from "@/lib/source-control/types";
import type { FileEntry } from "@/components/views/diffView/types";

export const directory = "/repo-review";
export const status: GitStatus = { current: "feature-17", tracking: null, ahead: 1, behind: 0, files: [], isClean: true };
export const commit: GitLogEntry = {
  hash: "b31b559ded5f", date: "2026-05-28T12:00:00Z", message: "Prepare review notes", refs: "", body: "",
  author_name: "Test Author", author_email: "author@example.test", filesChanged: 3, insertions: 3, deletions: 3, parents: [],
};
const identity = { provider: "github", instance: "github.com" };
export const endpoint = { displayUrl: "https://github.com/team/project", fingerprint: "review-fixture" };
export const context: SourceControlReadContext = {
  ...identity, accountId: "github.com#7", repositoryId: "repo-review", bindingRevision: 4, directory, primaryRemote: "origin",
};
export const pull: ChangeRequest = {
  ...identity, id: "team/project#17", number: 17, title: "PR 17",
  project: { ...identity, id: "team/project", owner: "team", name: "project", url: endpoint.displayUrl },
  url: `${endpoint.displayUrl}/pull/17`, state: "open", draft: false, base: "main", head: status.current ?? "", headSha: "head-17",
};
export const source = { kind: "pr", number: pull.number, sourceRepo: { owner: pull.project.owner, repo: pull.project.name } } as const;
export const paths = ["src/first.ts", "src/second.ts", "src/third.ts"];
export const files: FileEntry[] = paths.map((path) => ({
  path, index: "", working_dir: "M", insertions: 1, deletions: 1, isNew: false,
}));
export const comparisonFiles = paths.map((path) => ({ path, status: "M", insertions: 1, deletions: 1 }));
export const original = Array.from({ length: 80 }, (_, index) => `const line${index} = ${index};`).join("\n");
export const modified = original.replace("const line1 = 1;", "const line1 = 100;");
export const filePatch = (path: string) => [
  `diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`,
  "@@ -1,80 +1,80 @@",
  ...original.split("\n").flatMap((line, index) => index === 1 ? [`-${line}`, "+const line1 = 100;"] : [` ${line}`]),
  "",
].join("\n");

export type ReviewScopeState = {
  id: string;
  scope: "branch" | "commit" | "pr" | "turn";
  width?: number;
  wide?: boolean;
  rtl?: boolean;
  locale?: "ar";
  nested?: boolean;
  session?: boolean;
  reviewed?: boolean;
  reviewSubmitting?: boolean;
  result?: "loading" | "error" | "empty" | "files" | "missing-base" | "resolving-base" | "unavailable";
};
const states: readonly ReviewScopeState[] = [
  { id: "base", scope: "turn", result: "empty" },
  { id: "turn-loading", scope: "turn", session: true, result: "loading" },
  { id: "turn-error", scope: "turn", session: true, result: "error" },
  { id: "turn-files", scope: "turn", session: true, result: "files" },
  { id: "branch-resolving", scope: "branch", result: "resolving-base" },
  { id: "branch-missing", scope: "branch", result: "missing-base" },
  { id: "branch-loading", scope: "branch", result: "loading" },
  { id: "branch-error", scope: "branch", result: "error" },
  { id: "branch-empty", scope: "branch", result: "empty" },
  { id: "branch-wide", scope: "branch", result: "files", wide: true, width: 850, nested: true, session: true },
  { id: "branch-narrow", scope: "branch", result: "files", session: true, width: 390 },
  { id: "branch-submitting", scope: "branch", result: "files", session: true, reviewSubmitting: true, width: 740 },
  { id: "all-reviewed", scope: "branch", result: "files", reviewed: true },
  { id: "commit-wide", scope: "commit", result: "files", wide: true, width: 850 },
  { id: "commit-narrow", scope: "commit", result: "files", width: 390 },
  { id: "commit-empty", scope: "commit", result: "empty" },
  { id: "commit-loading", scope: "commit", result: "loading" },
  { id: "commit-error", scope: "commit", result: "error" },
  { id: "pr-stepping", scope: "pr", result: "files", width: 410 },
  { id: "pr-wide", scope: "pr", result: "files", wide: true, width: 850 },
  { id: "pr-empty", scope: "pr", result: "empty" },
  { id: "pr-loading", scope: "pr", result: "loading" },
  { id: "pr-error", scope: "pr", result: "error" },
  { id: "pr-unavailable", scope: "pr", result: "unavailable" },
  { id: "rtl", scope: "turn", result: "empty", width: 340, locale: "ar", rtl: true },
];
export const reviewScopeState = (name: string) => states.find((state) => state.id === name) ?? states[0];
export const reviewScopeError = "Could not load the comparison";
