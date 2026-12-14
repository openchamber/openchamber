import type { CachedValue } from "@/components/references/referenceCache";
import type { ChangeRequestWrite } from "@/components/sourceBoard/changeRequestWrites";
import type {
  Label,
  RepositoryChangeRequestReference,
  RepositoryIssueReference,
  RepositoryReferenceDetail,
  RepositoryReferenceReviewer,
  SourceControlAPI,
  SourceControlReadContext,
} from "@/lib/api/types";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

export const metaContext: SourceControlReadContext = {
  provider: "github",
  instance: "github.com",
  directory: "/work/app",
  repositoryId: "repo-1",
  accountId: "github.com#7",
  bindingRevision: 1,
  primaryRemote: "origin",
};

const unknown = unknownProviderDescriptor("github");

export const metaDescriptor: SourceControlProviderDescriptor = {
  ...unknown,
  label: "GitHub",
  order: 0,
  features: { ...unknown.features, issueAssignees: true, baseChange: true, reviews: true },
};

export const ada: RepositoryReferenceReviewer = { id: "ada-id", login: "ada" };
export const grace: RepositoryReferenceReviewer = { id: "grace-id", login: "grace" };
export const linus: RepositoryReferenceReviewer = { id: "linus-id", login: "linus" };
export const longLogin: RepositoryReferenceReviewer = { id: "long-id", login: "a-reviewer-with-a-remarkably-long-login-name" };

export const metaCandidates: RepositoryReferenceReviewer[] = [ada, grace, linus];
export const metaBranches = ["main", "release", "feature/login"];
export const metaLabels: Label[] = [
  { name: "bug", color: "d73a4a" },
  { name: "documentation", color: "0075ca" },
  { name: "good first issue", color: "7057ff" },
];

const sourceRepo = { owner: "acme", repo: "app", source: "origin" };

export const issueWith = (number: number, labels: Label[] = []): RepositoryIssueReference => ({
  kind: "issue",
  provider: "github",
  number,
  title: "Tidy the header",
  url: `https://github.com/acme/app/issues/${number}`,
  body: "",
  bodyTruncated: false,
  createdAt: null,
  updatedAt: null,
  author: null,
  labels,
  commentCount: 0,
  sourceRepo,
  state: "open",
});

export const pullWith = (
  number: number,
  state: RepositoryChangeRequestReference["state"] = "open",
  labels: Label[] = [],
): RepositoryChangeRequestReference => ({
  kind: "pull",
  provider: "github",
  number,
  title: "Login flow",
  url: `https://github.com/acme/app/pull/${number}`,
  body: "",
  bodyTruncated: false,
  createdAt: null,
  updatedAt: null,
  author: { login: "linus" },
  labels,
  commentCount: 0,
  sourceRepo,
  state,
  draft: false,
  head: "feature/login",
  base: "main",
  headSha: "f".repeat(40),
  headRepo: null,
});

export const pullDetail = (reviewers: RepositoryReferenceReviewer[]): CachedValue<RepositoryReferenceDetail> => ({
  status: "ready",
  value: {
    number: 12,
    comments: [],
    commentTotal: 0,
    pull: { reviewDecision: null, reviewers, additions: 1, deletions: 0, changedFiles: 1, commits: [], commitTotal: null },
  },
});

export const issueDetail = (assignees?: RepositoryReferenceReviewer[], writeAccess?: boolean): CachedValue<RepositoryReferenceDetail> => {
  const value: RepositoryReferenceDetail = { number: 7, comments: [], commentTotal: 0, pull: null };
  if (assignees) value.assignees = assignees;
  if (writeAccess !== undefined) value.writeAccess = writeAccess;
  return { status: "ready", value };
};

type Frame = { id: string; width: number; direction: "ltr" | "rtl" };

export type SourceBoardMetaEditorsState = Frame & (
  | { kind: "labels"; reference: RepositoryIssueReference | RepositoryChangeRequestReference }
  | { kind: "reviewers"; pull: RepositoryChangeRequestReference; detail: CachedValue<RepositoryReferenceDetail> }
  | { kind: "base"; pull: RepositoryChangeRequestReference; write: ChangeRequestWrite | null; sheet: boolean }
  | { kind: "assignees"; issue: RepositoryIssueReference; detail: CachedValue<RepositoryReferenceDetail>; writeAccess?: boolean; sheet: boolean }
);

const longLabels: Label[] = [
  { name: "needs a decision from the maintainers before work starts", color: "fbca04" },
  { name: "مساعدة مطلوبة", color: "008672" },
  { name: "потрібна допомога" },
];

export const sourceBoardMetaEditorsStates: readonly SourceBoardMetaEditorsState[] = [
  { id: "source-board-meta-editors-labels", width: 360, direction: "ltr", kind: "labels", reference: issueWith(7, metaLabels.slice(0, 2)) },
  { id: "source-board-meta-editors-labels-none", width: 360, direction: "ltr", kind: "labels", reference: issueWith(8) },
  { id: "source-board-meta-editors-labels-pull", width: 360, direction: "ltr", kind: "labels", reference: pullWith(12, "open", [metaLabels[2]]) },
  { id: "source-board-meta-editors-labels-long", width: 240, direction: "ltr", kind: "labels", reference: issueWith(9, longLabels) },
  { id: "source-board-meta-editors-reviewers", width: 360, direction: "ltr", kind: "reviewers", pull: pullWith(13), detail: pullDetail([ada]) },
  { id: "source-board-meta-editors-reviewers-loading", width: 360, direction: "ltr", kind: "reviewers", pull: pullWith(14), detail: { status: "loading" } },
  { id: "source-board-meta-editors-reviewers-merged", width: 360, direction: "ltr", kind: "reviewers", pull: pullWith(15, "merged"), detail: pullDetail([ada]) },
  { id: "source-board-meta-editors-reviewers-error", width: 360, direction: "ltr", kind: "reviewers", pull: pullWith(16), detail: { status: "error", error: "Not found" } },
  { id: "source-board-meta-editors-base", width: 360, direction: "ltr", kind: "base", pull: pullWith(17), write: null, sheet: false },
  { id: "source-board-meta-editors-base-busy", width: 360, direction: "ltr", kind: "base", pull: pullWith(18), write: "base", sheet: false },
  { id: "source-board-meta-editors-base-blocked", width: 360, direction: "ltr", kind: "base", pull: pullWith(19), write: "merge", sheet: false },
  { id: "source-board-meta-editors-assignees", width: 360, direction: "ltr", kind: "assignees", issue: issueWith(20), detail: issueDetail([ada, grace]), sheet: false },
  { id: "source-board-meta-editors-assignees-empty", width: 360, direction: "ltr", kind: "assignees", issue: issueWith(21), detail: issueDetail([]), sheet: false },
  { id: "source-board-meta-editors-assignees-loading", width: 360, direction: "ltr", kind: "assignees", issue: issueWith(22), detail: { status: "loading" }, sheet: false },
  { id: "source-board-meta-editors-assignees-unknown", width: 360, direction: "ltr", kind: "assignees", issue: issueWith(23), detail: issueDetail(), sheet: false },
  {
    id: "source-board-meta-editors-assignees-readonly",
    width: 360,
    direction: "ltr",
    kind: "assignees",
    issue: issueWith(24),
    detail: issueDetail([ada], false),
    writeAccess: false,
    sheet: false,
  },
  { id: "source-board-meta-editors-assignees-narrow", width: 160, direction: "ltr", kind: "assignees", issue: issueWith(25), detail: issueDetail([ada, longLogin]), sheet: false },
  { id: "source-board-meta-editors-rtl", width: 360, direction: "rtl", kind: "labels", reference: issueWith(26, longLabels) },
  { id: "source-board-meta-editors-assignees-rtl", width: 360, direction: "rtl", kind: "assignees", issue: issueWith(27), detail: issueDetail([ada, grace]), sheet: false },
];

export type MetaSourceControl = Pick<
  SourceControlAPI,
  | "changeRequestSetLabels"
  | "discussionSetLabels"
  | "issueSetLabels"
  | "referenceLabels"
  | "changeRequestSetReviewers"
  | "referenceReviewers"
  | "changeRequestSetBase"
  | "projectBranches"
  | "issueSetAssignees"
>;

const receipt = (context: SourceControlReadContext) => ({
  status: "succeeded" as const,
  replayed: false,
  result: {},
  actor: { provider: context.provider, instance: context.instance, providerAccountId: context.accountId },
  target: {
    repositoryId: context.repositoryId,
    bindingRevision: context.bindingRevision,
    primaryRemote: context.primaryRemote,
    project: { id: "1", owner: "acme", name: "app" },
  },
});

export const metaSourceControl = (onWrite: (name: string) => void): MetaSourceControl => ({
  changeRequestSetLabels: async (payload) => {
    onWrite("changeRequestSetLabels");
    return receipt(payload);
  },
  discussionSetLabels: async (payload) => {
    onWrite("discussionSetLabels");
    return receipt(payload);
  },
  issueSetLabels: async (payload) => {
    onWrite("issueSetLabels");
    return receipt(payload);
  },
  referenceLabels: async () => metaLabels,
  changeRequestSetReviewers: async (payload) => {
    onWrite("changeRequestSetReviewers");
    return receipt(payload);
  },
  referenceReviewers: async () => metaCandidates,
  changeRequestSetBase: async (payload) => {
    onWrite("changeRequestSetBase");
    return receipt(payload);
  },
  projectBranches: async () => metaBranches,
  issueSetAssignees: async (payload) => {
    onWrite("issueSetAssignees");
    return receipt(payload);
  },
});
