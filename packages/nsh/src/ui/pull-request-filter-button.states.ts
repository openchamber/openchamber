import type { PullRequestFilter } from "@/components/views/git/pullRequestFilter";
import type { PullRequestComparison } from "@/components/views/git/pullRequestSelection";

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  open?: boolean;
  mobile?: boolean;
  positionerClassName?: string;
  filter?: Partial<PullRequestFilter>;
  stateQualifier?: string;
  peopleQualifier?: string;
  data?: "single" | "network" | "labelLimit";
};

const PREFIX = "pull-request-filter-button";
const wide = { width: 320, direction: "ltr" } as const;
const unavailable = { repository: "fork/project", author: "octocat", labels: ["retired"] };
const longLabel = "تحسين طريقة عرض طلبات السحب عند استخدام واجهة ضيقة";
const limitLabels = Array.from({ length: 20 }, (_, index) => ({ name: `release-${index + 10}` }));

export const pullRequestFilterButtonStates: readonly Frame[] = [
  { ...wide, id: `${PREFIX}-base` },
  { ...wide, id: `${PREFIX}-single`, data: "single" },
  { ...wide, id: `${PREFIX}-network`, data: "network", positionerClassName: "z-[70]" },
  { ...wide, id: `${PREFIX}-status-taken`, stateQualifier: "is:merged" },
  { ...wide, id: `${PREFIX}-people-taken`, peopleQualifier: "author:octocat" },
  {
    ...wide, id: `${PREFIX}-both-taken`, stateQualifier: "is:merged", peopleQualifier: "author:octocat",
    filter: { status: "draft", people: "assigned" },
  },
  { ...wide, id: `${PREFIX}-stale`, filter: unavailable },
  { ...wide, id: `${PREFIX}-mobile`, width: 280, mobile: true },
  { ...wide, id: `${PREFIX}-narrow`, width: 160, filter: { ...unavailable, labels: [longLabel] } },
  {
    ...wide, id: `${PREFIX}-rtl`, direction: "rtl", locale: "ar",
    filter: { status: "merged", people: "created", labels: [longLabel] },
  },
  { ...wide, id: `${PREFIX}-limit`, data: "labelLimit", filter: { labels: limitLabels.map(({ name }) => name) } },
  { ...wide, id: `${PREFIX}-open`, open: true },
  { ...wide, id: `${PREFIX}-network-open`, open: true, data: "network", positionerClassName: "z-[70]" },
  { ...wide, id: `${PREFIX}-mobile-open`, width: 280, mobile: true, open: true },
  {
    ...wide, id: `${PREFIX}-rtl-open`, direction: "rtl", locale: "ar", open: true,
    filter: { status: "merged", labels: [longLabel] },
  },
];

export function pullRequestFilterFrames(id: string | null | undefined) {
  const selected = pullRequestFilterButtonStates.find((state) => state.id === id);
  return selected ? [selected] : pullRequestFilterButtonStates.filter((state) => !state.open);
}

const identity = { provider: "github", instance: "github.com" };
function pullRequest(number: number, owner: string, username: string, labels: NonNullable<PullRequestComparison["prs"][number]["labels"]> = []): PullRequestComparison["prs"][number] {
  return {
    ...identity,
    id: `${owner}-${number}`,
    number,
    project: { ...identity, id: `${owner}/project`, owner, name: "project", url: `https://github.com/${owner}/project` },
    author: { ...identity, id: username, username },
    labels,
    title: `PR ${number}`,
    url: `https://github.com/${owner}/project/pull/${number}`,
    state: "open",
    draft: false,
    base: "main",
    head: "feature",
  };
}

const bug = { name: "bug", color: "d73a4a" };
const docs = { name: "docs" };
const fixtures = {
  single: [pullRequest(1, "upstream", "nebula")],
  network: [pullRequest(1, "upstream", "nebula", [docs, bug]), pullRequest(2, "upstream", "nebula", [bug]), pullRequest(3, "fork", "octocat")],
  labelLimit: [pullRequest(1, "upstream", "nebula", [...limitLabels, { name: "blocked" }])],
};
const nothing = () => {};
const done = () => Promise.resolve();

export function fixtureComparison(frame: Frame, filter: PullRequestFilter, setFilter: PullRequestComparison["setFilter"]): PullRequestComparison {
  const prs = frame.data ? fixtures[frame.data] : [];
  return {
    enabled: true, readContext: null, provider: "github", diffUnavailable: false, selectedSource: null,
    prs, visiblePrs: prs, query: "", setQuery: nothing, filter, setFilter,
    stateQualifier: frame.stateQualifier ?? null, peopleQualifier: frame.peopleQualifier ?? null,
    loading: false, loadingMore: false, hasMore: false, incompleteProjectIds: [], error: null,
    refresh: done, revalidate: done, loadMore: done, select: nothing,
  };
}

const fixtureChoices = {
  single: { repositories: ["upstream/project"], authors: ["nebula"], labels: [] },
  network: { repositories: ["upstream/project", "fork/project"], authors: ["nebula", "octocat"], labels: [bug, docs] },
  labelLimit: { repositories: ["upstream/project"], authors: ["nebula"], labels: [{ name: "blocked" }, ...limitLabels] },
};

export function fixtureFilterChoices(data: Frame["data"], filter: PullRequestFilter) {
  if (!data) return undefined;
  const { repositories, authors, labels } = fixtureChoices[data];
  return {
    repositories: filter.repository ? [filter.repository, ...repositories.filter((value) => value !== filter.repository)] : repositories,
    authors: filter.author ? [filter.author, ...authors.filter((value) => value !== filter.author)] : authors,
    labels,
  };
}
