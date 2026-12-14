import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import type { ChangeRequestListStatus, RepositoryChangeRequestReference, RepositoryDiscussionReference, RepositoryIssueReference, TrackerDescriptor } from "@/lib/api/types";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";

export type ReferencePickerRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  item: ReferencePickerItem;
  pullStatus: ChangeRequestListStatus | null;
  highlighted: boolean;
  checked: boolean | null;
  diffIncluded: boolean;
  showRepository?: boolean;
};

export const REFERENCE_NOW = Date.parse("2026-12-01T12:00:00Z");

const unknown = unknownTrackerDescriptor("linear");

export const TRACKER_DESCRIPTOR: TrackerDescriptor = {
  ...unknown,
  name: "Linear",
  capabilities: { ...unknown.capabilities, labels: true, children: true, priority: true },
};

const common = {
  url: "https://github.com/openchamber/openchamber/issues/1",
  body: "",
  bodyTruncated: false,
  createdAt: "2026-11-20T12:00:00Z",
  commentCount: 0,
  labels: [],
  author: null,
  sourceRepo: { owner: "openchamber", repo: "openchamber", source: "origin" },
  provider: "github",
} as const;

const issue = (number: number, extra: Partial<RepositoryIssueReference>): RepositoryIssueReference => ({
  ...common,
  labels: [],
  kind: "issue",
  number,
  title: "Session list jumps when a reply finishes",
  state: "open",
  updatedAt: "2026-12-01T09:00:00Z",
  ...extra,
});

const pull = (number: number, extra: Partial<RepositoryChangeRequestReference>): RepositoryChangeRequestReference => ({
  ...common,
  labels: [],
  kind: "pull",
  number,
  title: "Keep the transcript scroll when the composer grows",
  state: "open",
  draft: false,
  head: "fix/scroll",
  base: "main",
  headSha: "abc123",
  headRepo: null,
  updatedAt: "2026-11-30T12:00:00Z",
  ...extra,
});

const discussion = (number: number, extra: Partial<RepositoryDiscussionReference>): RepositoryDiscussionReference => ({
  ...common,
  labels: [],
  kind: "discussion",
  number,
  title: "How do I run two servers side by side?",
  state: "open",
  answered: null,
  upvotes: 0,
  locked: false,
  category: { name: "Q&A", emoji: "🙏", answerable: true },
  updatedAt: "2026-11-24T12:00:00Z",
  ...extra,
});

const LABELS = [{ name: "bug", color: "d73a4a" }, { name: "sync", color: "0e8a16" }, { name: "needs-info" }];

const STATUS: ChangeRequestListStatus = { owner: "openchamber", repo: "openchamber", number: 12, checks: { state: "failure", total: 3, success: 2, failure: 1, pending: 0 }, mergeable: true, mergeableState: "clean" };

const base = { width: 520, direction: "ltr" as const, pullStatus: null, highlighted: false, checked: null, diffIncluded: false };

export const referencePickerRowStates: readonly ReferencePickerRowState[] = [
  { ...base, id: "reference-picker-row-issue", item: { source: "repository", reference: issue(42, { author: { login: "octocat" }, commentCount: 3 }) } },
  { ...base, id: "reference-picker-row-issue-labels", item: { source: "repository", reference: issue(43, { labels: LABELS }) } },
  { ...base, id: "reference-picker-row-issue-closed", item: { source: "repository", reference: issue(44, { state: "completed", updatedAt: "2026-12-01T11:59:40Z" }) } },
  { ...base, id: "reference-picker-row-issue-not-planned", item: { source: "repository", reference: issue(45, { state: "not_planned", updatedAt: null }) } },
  { ...base, id: "reference-picker-row-highlighted", highlighted: true, item: { source: "repository", reference: issue(46, {}) } },
  { ...base, id: "reference-picker-row-checked", checked: true, item: { source: "repository", reference: issue(47, {}) } },
  { ...base, id: "reference-picker-row-unchecked", checked: false, item: { source: "repository", reference: issue(48, {}) } },
  { ...base, id: "reference-picker-row-pull", pullStatus: STATUS, diffIncluded: true, item: { source: "repository", reference: pull(12, {}) } },
  { ...base, id: "reference-picker-row-pull-draft", item: { source: "repository", reference: pull(13, { draft: true }) } },
  { ...base, id: "reference-picker-row-pull-merged", item: { source: "repository", reference: pull(14, { state: "merged", updatedAt: "2025-10-01T12:00:00Z" }) } },
  { ...base, id: "reference-picker-row-upstream", item: { source: "repository", reference: issue(15, { sourceRepo: { owner: "anomalyco", repo: "opencode", source: "upstream" } }) } },
  { ...base, id: "reference-picker-row-show-repository", showRepository: true, item: { source: "repository", reference: issue(16, {}) } },
  { ...base, id: "reference-picker-row-discussion", item: { source: "repository", reference: discussion(7, { upvotes: 5 }) } },
  { ...base, id: "reference-picker-row-discussion-answered", item: { source: "repository", reference: discussion(8, { answered: true }) } },
  {
    ...base,
    id: "reference-picker-row-tracker",
    item: {
      source: "tracker",
      provider: "linear",
      item: {
        provider: "linear",
        id: "t1",
        identifier: "OC-118",
        title: "Port the permission card",
        url: "https://linear.app/oc/issue/OC-118",
        state: { id: "s1", name: "In Progress", category: "in-progress" },
        priority: "high",
        labels: [{ id: "l1", name: "nsh", color: "#5e6ad2" }],
        assignee: { name: "Taylor", avatarUrl: null },
        parent: { provider: "linear", id: "t0", identifier: "OC-100", title: "Native Shell port", url: "https://linear.app/oc/issue/OC-100", state: null },
        progress: { total: 4, done: 1, more: false },
        updatedAt: "2026-12-01T10:00:00Z",
      },
    },
  },
  {
    ...base,
    id: "reference-picker-row-tracker-backlog",
    item: {
      source: "tracker",
      provider: "linear",
      item: { provider: "linear", id: "t2", identifier: "OC-119", title: "Unassigned backlog item", url: "https://linear.app/oc/issue/OC-119", state: null, priority: "none", progress: { total: 30, done: 0, more: true }, updatedAt: null },
    },
  },
  { ...base, id: "reference-picker-row-long", item: { source: "repository", reference: issue(17, { title: "A reference title that runs long enough to wrap onto a second line and then be clamped there, as React's line-clamp-2 does with an ellipsis at the end of the second line" }) } },
  { ...base, id: "reference-picker-row-narrow", width: 220, checked: false, item: { source: "repository", reference: issue(18, { labels: LABELS, author: { login: "octocat" } }) } },
  { ...base, id: "reference-picker-row-rtl", direction: "rtl", item: { source: "repository", reference: issue(19, { title: "القائمة تقفز عند انتهاء الرد", labels: LABELS }) } },
];
