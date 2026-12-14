import { DEFAULT_REPOSITORY_FILTER, DEFAULT_TRACKER_FILTER, type ReferencePickerItem } from "@/components/references/referencePickerItems";
import type { RepositoryIssueReference, TrackerDescriptor } from "@/lib/api/types";

import type { ReferenceBrowserListView, ReferenceBrowserView } from "./reference-browser";

const noop = () => undefined;

export const referenceTrackerDescriptor: TrackerDescriptor = {
  id: "linear",
  name: "Linear",
  authMethods: [],
  capabilities: {
    multipleAccounts: false,
    stateUpdate: true,
    children: false,
    labels: true,
    priority: true,
    fields: false,
    filters: { people: true, priority: true, saved: false },
    projectMapping: false,
    sessionComments: false,
    comments: true,
    hostAccess: false,
  },
  stateFilters: ["open", "closed", "all"],
  urlPatterns: [],
  identifierPattern: "[A-Z]+-\\d+",
};

const issue = (number: number, title: string, labels: string[]): RepositoryIssueReference => ({
  kind: "issue",
  state: "open",
  number,
  title,
  url: `https://github.com/acme/app/issues/${number}`,
  body: "",
  bodyTruncated: false,
  createdAt: "2026-12-01T10:00:00Z",
  updatedAt: "2026-12-09T10:00:00Z",
  author: { login: "octocat" },
  labels: labels.map((name) => ({ name })),
  commentCount: 2,
  sourceRepo: { owner: "acme", repo: "app", source: "github" },
  provider: "github",
});

export const referenceBrowserItems: readonly ReferencePickerItem[] = [
  { source: "repository", reference: issue(101, "Composer loses focus after a paste", ["bug"]), directory: "/Users/dev/app" },
  { source: "repository", reference: issue(102, "Document the reference picker's advanced search qualifiers for every provider", ["docs"]), directory: "/Users/dev/app" },
];

const list = (patch: Partial<ReferenceBrowserListView> = {}): ReferenceBrowserListView => ({
  status: "ready",
  error: null,
  hasMore: false,
  loadMore: noop,
  loadingMore: false,
  refreshing: false,
  retry: noop,
  unavailable: null,
  ...patch,
});

export const referenceBrowserView = (patch: Partial<ReferenceBrowserView> = {}): ReferenceBrowserView => ({
  source: "repository",
  directory: "/Users/dev/app",
  across: false,
  discussions: true,
  isMobile: false,
  descriptor: { label: "GitHub", features: { advancedSearch: true } },
  term: "pullRequest",
  sourceStatus: "ready",
  repositoryKind: "issue",
  repositoryFilter: DEFAULT_REPOSITORY_FILTER,
  tracker: null,
  trackerDescriptor: referenceTrackerDescriptor,
  trackerFilter: DEFAULT_TRACKER_FILTER,
  savedFilters: [],
  savedFiltersSettled: true,
  savedFiltersConnected: true,
  query: "",
  debouncedQuery: "",
  setQuery: noop,
  selectRepositoryKind: noop,
  selectRepositoryFilter: noop,
  selectTrackerFilter: noop,
  list: list(),
  items: referenceBrowserItems,
  pullStatusOf: () => ({ status: "idle" }),
  effectiveHighlightKey: null,
  now: Date.parse("2026-12-10T10:00:00Z"),
  showItem: noop,
  ...patch,
});

export type ReferenceBrowserState = {
  id: string;
  part: "tabs" | "search" | "list";
  width: number;
  direction: "ltr" | "rtl";
  patch: Partial<ReferenceBrowserView>;
};

export const referenceBrowserStates: readonly ReferenceBrowserState[] = [
  { id: "reference-browser-tabs", part: "tabs", width: 480, direction: "ltr", patch: {} },
  { id: "reference-browser-tabs-pulls", part: "tabs", width: 480, direction: "ltr", patch: { repositoryKind: "pull", discussions: false } },
  { id: "reference-browser-search", part: "search", width: 480, direction: "ltr", patch: {} },
  { id: "reference-browser-search-query", part: "search", width: 480, direction: "ltr", patch: { query: "is:closed focus", list: list({ refreshing: true }) } },
  { id: "reference-browser-search-tracker", part: "search", width: 480, direction: "ltr", patch: { source: "tracker:linear", tracker: "linear" } },
  { id: "reference-browser-list", part: "list", width: 480, direction: "ltr", patch: {} },
  { id: "reference-browser-list-empty", part: "list", width: 480, direction: "ltr", patch: { items: [] } },
  { id: "reference-browser-list-loading", part: "list", width: 480, direction: "ltr", patch: { list: list({ status: "loading" }) } },
  { id: "reference-browser-list-error", part: "list", width: 480, direction: "ltr", patch: { list: list({ status: "error", error: "502 Bad Gateway" }) } },
  { id: "reference-browser-list-refresh-error", part: "list", width: 480, direction: "ltr", patch: { list: list({ error: "rate limited" }) } },
  { id: "reference-browser-list-disconnected", part: "list", width: 480, direction: "ltr", patch: { sourceStatus: "disconnected" } },
  { id: "reference-browser-list-unsupported", part: "list", width: 480, direction: "ltr", patch: { sourceStatus: "unsupported" } },
  { id: "reference-browser-list-no-project", part: "list", width: 480, direction: "ltr", patch: { directory: null } },
  { id: "reference-browser-list-more", part: "list", width: 480, direction: "ltr", patch: { list: list({ hasMore: true, loadingMore: true }) } },
  { id: "reference-browser-narrow", part: "search", width: 240, direction: "ltr", patch: { isMobile: true } },
  { id: "reference-browser-rtl", part: "list", width: 480, direction: "rtl", patch: { items: [] } },
];
