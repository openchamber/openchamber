import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";
import type { ChangeRequestRevision, CISummary, RepositoryChangeRequestReference, RepositoryDiscussionReference, RepositoryIssueReference, RepositoryReferenceDetail, TrackerItem } from "@/lib/api/types";

import type { ReferencePreviewProps } from "./reference-preview";

const github = unknownProviderDescriptor("github");
const reviewHost = unknownProviderDescriptor("review-host");
export const referenceProviders = [
  { ...github, label: "GitHub", features: { ...github.features, branchHeads: true, discussions: true, commentEdit: true, issueEdit: true, changeRequestEdit: true } },
  { ...reviewHost, label: "Review Host", features: { ...reviewHost.features, revisions: true, branchHeads: false } },
];
const tracker = unknownTrackerDescriptor("linear");
export const referenceTrackers = [
  { ...tracker, name: "Linear", capabilities: { ...tracker.capabilities, children: true, labels: true, priority: true, fields: true, comments: true } },
];

const longBody = "A long description with **Markdown** that remains expanded on a fresh profile.\n\n".repeat(8);
const pull: RepositoryChangeRequestReference = {
  kind: "pull", provider: "github", number: 12, title: "Preview layout", url: "https://github.com/acme/app/pull/12",
  body: "", bodyTruncated: false, createdAt: null, updatedAt: "2026-04-01T12:00:00Z",
  author: { login: "octocat" }, labels: [{ name: "design", color: "7057ff" }], commentCount: 0,
  sourceRepo: { owner: "acme", repo: "app", source: "origin" },
  state: "open", draft: false, head: "feature", base: "main", headSha: "abc", headRepo: null,
};
const issue: RepositoryIssueReference = { ...pull, kind: "issue", state: "open", number: 15, url: "https://github.com/acme/app/issues/15" };
const discussion: RepositoryDiscussionReference = {
  ...pull, kind: "discussion", state: "open", number: 16, url: "https://github.com/acme/app/discussions/16", author: null,
  answered: true, upvotes: 3, locked: true, category: { name: "Q&A", emoji: null, answerable: true },
};
const change: RepositoryChangeRequestReference = {
  ...pull, provider: "review-host", number: 4321, url: "https://review.example.com/c/app/+/4321",
  draft: true, workInProgress: true, private: true, topic: "login", head: "refs/changes/21/4321/2",
};

const success: CISummary = { state: "success", total: 2, success: 2, failure: 0, pending: 0 };
const pending: CISummary = { ...success, state: "pending", success: 1, pending: 1 };
const failure: CISummary = { ...success, state: "failure", success: 1, failure: 1 };
export const checksStates = [
  { id: "reference-preview-checks-success", checks: success },
  { id: "reference-preview-checks-pending", checks: pending },
  { id: "reference-preview-checks-failure", checks: failure },
];
export const pillStates = [
  { id: "reference-preview-pill", icon: "record-circle", color: "var(--pr-open)", label: "Open" },
  { id: "reference-preview-pill-long", icon: "git-merge", color: "var(--pr-merged)", label: "Зміни об’єднано в основну гілку" },
] as const;

const pullDetail: NonNullable<RepositoryReferenceDetail["pull"]> = {
  additions: 3, deletions: 1, changedFiles: 1, reviewDecision: "approved", reviewers: [],
  checks: success, commits: [], commitTotal: 0,
};
const detail: RepositoryReferenceDetail = { number: pull.number, comments: [], commentTotal: 0, pull: pullDetail };
const editableDetail = { ...detail, body: "Complete description from the host." };
const stackLayers = [
  { number: 11, title: "Shared groundwork", url: "https://github.com/acme/app/pull/11", state: "open", draft: false, head: "groundwork" },
  { number: 12, title: "Preview layout", url: pull.url, state: "open", draft: false, head: pull.head },
] satisfies NonNullable<NonNullable<RepositoryReferenceDetail["pull"]>["stack"]>["layers"];
const comment = {
  author: { login: "sam" }, body: "A comment on the preview.", createdAt: "2026-04-01T11:00:00Z",
  url: `${pull.url}#comment-1`, path: null, line: null, review: null, id: "comment-1",
};
const mentions = [
  { kind: "issue", number: 8, title: "The header story", url: "https://github.com/acme/app/issues/8", repo: "acme/app", createdAt: "2026-04-01T10:00:00Z", author: { login: "riri" } },
  { kind: "pull", number: 9, title: "Follow-up", url: "https://github.com/acme/other/pull/9", repo: "acme/other", createdAt: "2026-04-01T12:00:00Z", author: { login: "alex" } },
] satisfies NonNullable<RepositoryReferenceDetail["references"]>;
const comments = [
  { id: "second", author: null, createdAt: "2026-04-01T11:00:00Z", body: "Second tracker comment" },
  { id: "first", author: null, createdAt: "2026-04-01T10:00:00Z", body: "First tracker comment" },
];
const trackerItem: TrackerItem = {
  provider: "linear", id: "issue", identifier: "ENG-12", title: "Preview layout", url: "https://linear.app/acme/issue/ENG-12",
  state: { id: "started", name: "In progress", category: "in-progress" }, assignee: { name: "Alex", avatarUrl: null },
  container: { id: "eng", key: "ENG", name: "Engineering" }, priority: "high", labels: [], description: "", comments: [],
};
const child = { ...trackerItem, id: "child", identifier: "ENG-13", title: "Verify the preview" };
const ready = <T>(value: T) => ({ status: "ready" as const, value });
const error = { status: "error", error: "Host unavailable" } as const;
const loading = { status: "loading" } as const;
const idle = { status: "idle" } as const;
const revisions: ChangeRequestRevision[] = [
  { number: 1, sha: "a", createdAt: null, ref: "refs/changes/21/4321/1", kind: "rework" },
  { number: 2, sha: "b", createdAt: null, ref: "refs/changes/21/4321/2", kind: "trivial-rebase" },
];
const repoItem = (reference: RepositoryChangeRequestReference | RepositoryIssueReference | RepositoryDiscussionReference): ReferencePreviewProps["item"] => ({
  source: "repository", reference,
});
const trackerReference: ReferencePreviewProps["item"] = { source: "tracker", provider: "linear", item: trackerItem };

type PreviewData = Pick<ReferencePreviewProps, "item" | "pinned" | "purpose" | "repositoryDetail" | "trackerDetail" | "includeDiff">;
type Options = {
  editable?: boolean;
  save?: "reject" | "pending";
  revisions?: "multiple" | "single";
  checked?: boolean;
  checksAction?: boolean;
  slots?: boolean;
  reply?: boolean;
  direction?: "ltr" | "rtl";
  width?: number;
};
const defaults: PreviewData = {
  item: repoItem(pull), pinned: false, purpose: "attach", repositoryDetail: ready(detail), trackerDetail: idle, includeDiff: false,
};
const state = (name: string, changes: Partial<PreviewData> = {}, options: Options = {}) => ({
  id: `reference-preview-${name}`, width: options.width ?? 560, direction: options.direction ?? "ltr",
  height: changes.pinned || changes.item === null ? 400 : undefined,
  props: { ...defaults, ...changes, includeDiff: options.checked ?? defaults.includeDiff },
  options,
});
const trackerData = { item: trackerReference, repositoryDetail: idle, trackerDetail: ready(trackerItem) };
const trackerWithFields = {
  ...trackerItem,
  updatedAt: "2026-04-01T10:00:00Z",
  fields: [{ id: "points", label: "Story points", value: "5" }, { id: "due", label: "Due date", value: "2026-04-05" }],
};
const fieldData = { ...trackerData, item: { source: "tracker", provider: "linear", item: trackerWithFields } as const };
const discussionData = { item: repoItem(discussion), repositoryDetail: ready({ ...detail, number: discussion.number, pull: null }) };
export const referencePreviewStates = [
  state("empty", { item: null }),
  state("pull", {}, { checksAction: true }),
  state("pull-pinned", { pinned: true }, { checked: true }),
  state("pull-worktree", { purpose: "worktree" }),
  state("pull-loading", { pinned: true, repositoryDetail: loading }, { slots: true }),
  state("pull-error", { pinned: true, repositoryDetail: error }, { slots: true }),
  state("pull-checks-pending", { repositoryDetail: ready({ ...detail, pull: { ...pullDetail, checks: pending } }) }),
  state("pull-checks-failure", { repositoryDetail: ready({ ...detail, pull: { ...pullDetail, checks: failure } }) }),
  state("pull-closed", { item: repoItem({ ...pull, state: "closed" }) }),
  state("pull-stack", { repositoryDetail: ready({ ...detail, pull: { ...pullDetail, stack: { number: 3, base: "main", layers: stackLayers } } }) }),
  state("pull-stack-single", { repositoryDetail: ready({ ...detail, pull: { ...pullDetail, stack: { number: null, base: "main", layers: stackLayers.slice(0, 1) } } }) }),
  state("pull-activity", { repositoryDetail: ready({ ...detail, comments: [comment], commentTotal: 1, references: mentions }) }),
  state("pull-threads-unavailable", { repositoryDetail: ready({ ...detail, threadsUnavailable: true, comments: [comment], commentTotal: 1 }) }),
  state("pull-long", { item: repoItem({ ...pull, body: longBody }) }),
  state("pull-narrow", { item: repoItem({ ...pull, title: "An especially long change title that must wrap on a small screen" }) }, { width: 300 }),
  state("pull-rtl", { item: repoItem({ ...pull, title: "معاينة التغييرات قبل إرفاق طلب السحب" }) }, { direction: "rtl", width: 360 }),
  state("pull-revisions-unsupported", {}, { revisions: "multiple" }),
  state("change-revisions", { item: repoItem(change) }, { revisions: "multiple" }),
  state("change-single-revision", { item: repoItem({ ...change, draft: false }) }, { revisions: "single" }),
  state("edit", { repositoryDetail: ready(editableDetail) }, { editable: true }),
  state("edit-rejected", { repositoryDetail: ready(editableDetail) }, { editable: true, save: "reject" }),
  state("edit-saving", { repositoryDetail: ready(editableDetail) }, { editable: true, save: "pending" }),
  state("edit-loading", { repositoryDetail: loading }, { editable: true }),
  state("edit-error", { repositoryDetail: error }, { editable: true }),
  state("edit-denied", { repositoryDetail: ready({ ...editableDetail, viewerCanUpdate: false }) }, { editable: true }),
  state("edit-linked", { item: repoItem({ ...pull, linked: true }), repositoryDetail: ready(editableDetail) }, { editable: true }),
  state("edit-truncated", { item: repoItem({ ...pull, body: "Cut body", bodyTruncated: true }) }, { editable: true }),
  state("edit-truncated-ready", { item: repoItem({ ...pull, body: "Cut body", bodyTruncated: true }), repositoryDetail: ready(editableDetail) }, { editable: true }),
  state("issue", { item: repoItem(issue), repositoryDetail: ready({ ...detail, pull: null, assignees: [{ id: "alex", login: "alex" }] }) }),
  state("issue-worktree", { item: repoItem(issue), purpose: "worktree", repositoryDetail: ready({ ...detail, pull: null }) }, { slots: true }),
  state("discussion", discussionData, { reply: true }),
  state("discussion-unanswered", { ...discussionData, item: repoItem({ ...discussion, answered: false, upvotes: 0, locked: false }) }),
  state("discussion-worktree", { ...discussionData, purpose: "worktree", item: repoItem({ ...discussion, category: { ...discussion.category, answerable: false } }) }),
  state("discussion-loading", { ...discussionData, repositoryDetail: loading }, { reply: true }),
  state("discussion-error", { ...discussionData, repositoryDetail: error }, { reply: true }),
  state("discussion-denied", { ...discussionData, repositoryDetail: ready({ ...discussionData.repositoryDetail.value, discussion: { canComment: false, canClose: false, canReopen: false } }) }, { reply: true }),
  state("tracker", trackerData, { reply: true }),
  state("tracker-unsupported", { ...trackerData, item: { source: "tracker", provider: "acme", item: { ...trackerItem, provider: "acme", state: null } } }, { reply: true }),
  state("tracker-pinned", { ...trackerData, pinned: true }, { slots: true }),
  state("tracker-loading", { ...trackerData, pinned: true, trackerDetail: loading }),
  state("tracker-error", { ...trackerData, pinned: true, trackerDetail: error }),
  state("tracker-long", { ...trackerData, trackerDetail: ready({ ...trackerItem, description: longBody, comments, children: [child] }) }),
  state("tracker-children-more", { ...trackerData, purpose: "worktree", trackerDetail: ready({ ...trackerItem, children: [child], childrenMore: true }) }),
  state("tracker-fields-loading", { ...fieldData, trackerDetail: loading }),
  state("tracker-fields-same", { ...fieldData, trackerDetail: ready(trackerWithFields) }),
  state("tracker-fields-newer", { ...fieldData, trackerDetail: ready({ ...trackerWithFields, updatedAt: "2026-04-01T11:00:00Z", fields: [{ id: "points", label: "Story points", value: "8" }] }) }),
  state("tracker-fields-removed", { ...fieldData, trackerDetail: ready({ ...trackerWithFields, updatedAt: "2026-04-01T11:00:00Z", fields: undefined }) }),
  state("tracker-fields-older", { ...fieldData, trackerDetail: ready({ ...trackerWithFields, updatedAt: "2026-04-01T09:00:00Z", fields: [] }) }),
];

export const revisionsFor = (mode: Options["revisions"]) => mode === "single" ? revisions.slice(0, 1) : revisions;
