import type { ChangeRequestEntry, PullRequestComparison } from "@/components/views/git/pullRequestSelection";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

const gitlabBase = unknownProviderDescriptor("gitlab");

export const gitlabDescriptor: SourceControlProviderDescriptor = {
  ...gitlabBase,
  label: "GitLab",
  terminology: { ...gitlabBase.terminology, changeRequest: "mergeRequest", changeRequestPrefix: "!", abbreviation: "MR", promptNoun: "merge request" },
};

const noop = () => undefined;
const resolved = () => Promise.resolve();

export const pullRequest = (number: number, title: string, owner = "acme", name = "app", provider = "github"): ChangeRequestEntry => ({
  provider,
  instance: `${provider}.com`,
  id: `pr-${owner}-${name}-${number}`,
  number,
  project: { provider, instance: `${provider}.com`, id: `${owner}/${name}`, owner, name, url: `https://github.com/${owner}/${name}` },
  title,
  url: `https://github.com/${owner}/${name}/pull/${number}`,
  state: "open",
  draft: false,
  base: "main",
  head: `feature/${number}`,
});

export type PullRequestListPanelFilterChoices = {
  repositories: string[];
  authors: string[];
  labels: { name: string; color?: string }[];
};

export type PullRequestListPanelState = {
  id: string;
  filterChoices: PullRequestListPanelFilterChoices;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  comparison: Partial<PullRequestComparison>;
  focusSelected?: boolean;
};

export const pullRequestComparison = (patch: Partial<PullRequestComparison>): PullRequestComparison => {
  const prs = patch.prs ?? [];
  return {
    enabled: true,
    readContext: null,
    provider: "github",
    diffUnavailable: false,
    selectedSource: null,
    prs,
    visiblePrs: prs,
    query: "",
    setQuery: noop,
    filter: { status: "open", people: "any", repository: "", author: "", labels: [] },
    setFilter: noop,
    stateQualifier: null,
    peopleQualifier: null,
    loading: false,
    loadingMore: false,
    hasMore: false,
    incompleteProjectIds: [],
    error: null,
    refresh: resolved,
    revalidate: resolved,
    loadMore: resolved,
    select: noop,
    ...patch,
  };
};

const appChoices: PullRequestListPanelFilterChoices = { repositories: ["acme/app"], authors: [], labels: [] };
const projectChoices: PullRequestListPanelFilterChoices = { repositories: ["acme/app", "acme/docs"], authors: [], labels: [] };
const noChoices: PullRequestListPanelFilterChoices = { repositories: [], authors: [], labels: [] };

const two = [pullRequest(12, "Keep the composer focused after a paste"), pullRequest(13, "A pull request with a very long title that has to be truncated in the list")];

export const pullRequestListPanelStates: readonly PullRequestListPanelState[] = [
  { id: "pull-request-list-panel-list", filterChoices: appChoices, width: 360, height: 260, direction: "ltr", comparison: { prs: two, visiblePrs: two } },
  { id: "pull-request-list-panel-selected", filterChoices: appChoices, width: 360, height: 260, direction: "ltr", comparison: { prs: two, visiblePrs: two, selectedSource: { kind: "pr", number: 12, sourceRepo: { owner: "acme", repo: "app" } } } },
  { id: "pull-request-list-panel-projects", filterChoices: projectChoices, width: 360, height: 260, direction: "ltr", comparison: { prs: [two[0]!, pullRequest(4, "Docs fix", "acme", "docs")], visiblePrs: [two[0]!, pullRequest(4, "Docs fix", "acme", "docs")] } },
  { id: "pull-request-list-panel-loading", filterChoices: noChoices, width: 360, height: 160, direction: "ltr", comparison: { loading: true } },
  { id: "pull-request-list-panel-error", filterChoices: noChoices, width: 360, height: 160, direction: "ltr", comparison: { error: "Rate limited" } },
  { id: "pull-request-list-panel-empty", filterChoices: noChoices, width: 360, height: 160, direction: "ltr", comparison: {} },
  { id: "pull-request-list-panel-partial", filterChoices: noChoices, width: 360, height: 160, direction: "ltr", comparison: { incompleteProjectIds: ["acme/docs"] } },
  { id: "pull-request-list-panel-more", filterChoices: appChoices, width: 360, height: 260, direction: "ltr", comparison: { prs: two, visiblePrs: two, hasMore: true, query: "focus" } },
  { id: "pull-request-list-panel-focus-selected", filterChoices: appChoices, width: 360, height: 260, direction: "ltr", focusSelected: true, comparison: { prs: two, visiblePrs: two, selectedSource: { kind: "pr", number: 13, sourceRepo: { owner: "acme", repo: "app" } } } },
  { id: "pull-request-list-panel-filtered", filterChoices: appChoices, width: 360, height: 200, direction: "ltr", comparison: { prs: two, visiblePrs: [], query: "nothing matches" } },
  { id: "pull-request-list-panel-inline-error", filterChoices: appChoices, width: 360, height: 260, direction: "ltr", comparison: { prs: two, visiblePrs: two, error: "Rate limited", hasMore: true } },
  { id: "pull-request-list-panel-inline-partial", filterChoices: appChoices, width: 360, height: 260, direction: "ltr", comparison: { prs: two, visiblePrs: two, incompleteProjectIds: ["acme/docs"] } },
  { id: "pull-request-list-panel-loading-more", filterChoices: appChoices, width: 360, height: 260, direction: "ltr", comparison: { prs: two, visiblePrs: two, hasMore: true, loadingMore: true } },
  { id: "pull-request-list-panel-error-more", filterChoices: noChoices, width: 360, height: 200, direction: "ltr", comparison: { error: "Timed out", hasMore: true } },
  { id: "pull-request-list-panel-gitlab", filterChoices: appChoices, width: 360, height: 200, direction: "ltr", comparison: { provider: "gitlab", prs: [pullRequest(7, "Merge request title", "acme", "app", "gitlab")], visiblePrs: [pullRequest(7, "Merge request title", "acme", "app", "gitlab")] } },
  { id: "pull-request-list-panel-gitlab-empty", filterChoices: noChoices, width: 360, height: 160, direction: "ltr", comparison: { provider: "gitlab" } },
  { id: "pull-request-list-panel-narrow", filterChoices: appChoices, width: 200, height: 260, direction: "ltr", comparison: { prs: two, visiblePrs: two } },
  { id: "pull-request-list-panel-rtl", filterChoices: appChoices, width: 360, height: 260, direction: "rtl", comparison: { prs: two, visiblePrs: two } },
];
