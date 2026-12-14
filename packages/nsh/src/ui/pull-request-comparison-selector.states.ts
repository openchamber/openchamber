import type { ChangeRequest, Project } from "@/lib/source-control/types";
import type { WalkthroughSource } from "@/lib/walkthrough/types";

const IDENTITY = { provider: "github", instance: "github.com" } as const;

const project: Project = { ...IDENTITY, id: "upstream/project", owner: "upstream", name: "project", url: "https://github.com/upstream/project" };

const changeRequest = (number: number, title: string): ChangeRequest => ({
  ...IDENTITY,
  id: `upstream/project#${number}`,
  number,
  project,
  title,
  url: `https://github.com/upstream/project/pull/${number}`,
  state: "open",
  draft: false,
  base: "main",
  head: `feature-${number}`,
  author: { ...IDENTITY, id: "user-octocat", username: "octocat" },
});

export const pullRequestComparisonPrs: readonly ChangeRequest[] = [
  changeRequest(12, "Speed up the diff view"),
  changeRequest(15, "Fix the session list scroll"),
];

const forkProject: Project = { ...IDENTITY, id: "fork/project", owner: "fork", name: "project", url: "https://github.com/fork/project" };

const forkRequest: ChangeRequest = {
  ...IDENTITY,
  id: "fork/project#7",
  number: 7,
  project: forkProject,
  title: "Translate the review notes",
  url: "https://github.com/fork/project/pull/7",
  state: "open",
  draft: false,
  base: "main",
  head: "notes-7",
  author: { ...IDENTITY, id: "user-nebula", username: "nebula" },
  labels: [{ name: "docs" }, { name: "bug", color: "d73a4a" }],
};

export type PullRequestComparisonFilterChoices = {
  repositories: string[];
  authors: string[];
  labels: { name: string; color?: string }[];
};

export type PullRequestComparisonData = {
  selectedSource: Extract<WalkthroughSource, { kind: "pr" }> | null;
  prs: readonly ChangeRequest[];
  loading: boolean;
  hasMore: boolean;
  incompleteProjectIds: readonly string[];
  error: string | null;
  filterChoices: PullRequestComparisonFilterChoices;
};

export type PullRequestComparisonSelectorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  mobile: boolean;
  data: PullRequestComparisonData;
};

const ready: PullRequestComparisonData = {
  selectedSource: null,
  prs: pullRequestComparisonPrs,
  loading: false,
  hasMore: false,
  incompleteProjectIds: [],
  error: null,
  filterChoices: { repositories: ["upstream/project"], authors: ["octocat"], labels: [] },
};

const network: PullRequestComparisonData = {
  ...ready,
  prs: [...pullRequestComparisonPrs, forkRequest],
  filterChoices: {
    repositories: ["upstream/project", "fork/project"],
    authors: ["octocat", "nebula"],
    labels: [{ name: "bug", color: "d73a4a" }, { name: "docs" }],
  },
};

const selected: PullRequestComparisonData = {
  ...ready,
  selectedSource: { kind: "pr", number: 12, sourceRepo: { owner: "upstream", repo: "project" }, revision: "abcdef1234567" },
};

export const pullRequestComparisonSelectorStates: readonly PullRequestComparisonSelectorState[] = [
  { id: "pull-request-comparison-selector-base", width: 320, direction: "ltr", mobile: false, data: ready },
  { id: "pull-request-comparison-selector-selected", width: 320, direction: "ltr", mobile: false, data: selected },
  { id: "pull-request-comparison-selector-mobile", width: 320, direction: "ltr", mobile: true, data: ready },
  { id: "pull-request-comparison-selector-narrow", width: 160, direction: "ltr", mobile: false, data: selected },
  { id: "pull-request-comparison-selector-rtl", width: 320, direction: "rtl", mobile: false, data: selected },
  { id: "pull-request-comparison-selector-loading", width: 320, direction: "ltr", mobile: false, data: { ...ready, loading: true } },
  { id: "pull-request-comparison-selector-error", width: 320, direction: "ltr", mobile: false, data: { ...ready, prs: [], error: "The host did not answer.", filterChoices: { repositories: [], authors: [], labels: [] } } },
  { id: "pull-request-comparison-selector-network", width: 320, direction: "ltr", mobile: false, data: network },
  { id: "pull-request-comparison-selector-partial", width: 320, direction: "ltr", mobile: false, data: { ...ready, incompleteProjectIds: ["fork/project"], hasMore: true } },
];
