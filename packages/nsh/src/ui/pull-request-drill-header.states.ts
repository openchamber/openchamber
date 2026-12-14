import type { PullRequestSource } from "@/lib/diff/pullRequestDiff";
import type { ChangeRequest } from "@/lib/source-control/types";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";

export type PullRequestDrillHeaderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  source: PullRequestSource;
  entry: ChangeRequest | null;
  reference: string;
  term: ChangeRequestTerm;
  refreshing: boolean;
};

const ENTRY: ChangeRequest = {
  provider: "github",
  instance: "github.com",
  id: "pr-1842",
  number: 1842,
  project: { provider: "github", instance: "github.com", id: "example/repo", owner: "example", name: "repo", url: "https://github.com/example/repo" },
  title: "Lock the cache before the read so two writers cannot both commit",
  url: "https://github.com/example/repo/pull/1842",
  state: "open",
  draft: false,
  base: "main",
  head: "feature/cache-lock",
};

export const pullRequestDrillHeaderStates: readonly PullRequestDrillHeaderState[] = [
  { id: "pr-drill-entry", width: 420, direction: "ltr", source: { kind: "pr", number: 1842 }, entry: ENTRY, reference: "#1842", term: "pullRequest", refreshing: false },
  { id: "pr-drill-fork", width: 420, direction: "ltr", source: { kind: "pr", number: 77, sourceRepo: { owner: "contributor", repo: "repo" } }, entry: null, reference: "#77", term: "pullRequest", refreshing: false },
  { id: "pr-drill-loading", width: 420, direction: "ltr", source: { kind: "pr", number: 12 }, entry: null, reference: "!12", term: "mergeRequest", refreshing: true },
  { id: "pr-drill-revision", width: 420, direction: "ltr", source: { kind: "pr", number: 1842, revision: "a1b2c3d4e5f6" }, entry: ENTRY, reference: "#1842", term: "pullRequest", refreshing: false },
  { id: "pr-drill-narrow", width: 200, direction: "ltr", source: { kind: "pr", number: 1842 }, entry: ENTRY, reference: "#1842", term: "pullRequest", refreshing: false },
  { id: "pr-drill-rtl", width: 420, direction: "rtl", source: { kind: "pr", number: 1842 }, entry: ENTRY, reference: "#1842", term: "pullRequest", refreshing: false },
];
