import type { RepositoryReference, SourceControlReadContext, TrackerDescriptor, TrackerItemSummary } from "@/lib/api/types";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { ChangeRequestVoteLabel } from "@/lib/source-control/types";

const providerDescriptor = (id: string, label: string, features: Partial<SourceControlProviderDescriptor["features"]>): SourceControlProviderDescriptor => {
  const base = unknownProviderDescriptor(id);
  return { ...base, label, features: { ...base.features, ...features } };
};

export const sourceBoardDescriptors: readonly SourceControlProviderDescriptor[] = [
  providerDescriptor("github", "GitHub", { reviews: true }),
  providerDescriptor("gitlab", "GitLab", { reviews: true, startThread: true }),
  providerDescriptor("gerrit", "Gerrit", { reviews: true, reviewModel: "votes" }),
  providerDescriptor("forgejo", "Forgejo", {}),
];

const common = (provider: string, number: number, title: string) => ({
  number,
  title,
  url: `https://example.com/acme/app/${number}`,
  body: "",
  bodyTruncated: false,
  createdAt: null,
  updatedAt: null,
  author: { login: "octocat" },
  labels: [],
  commentCount: 0,
  sourceRepo: { owner: "acme", repo: "app", source: provider },
  provider,
});

const issue = (provider: string, number: number): RepositoryReference => ({ ...common(provider, number, "Composer loses focus"), kind: "issue", state: "open" });

const discussion = (provider: string, number: number): RepositoryReference => ({ ...common(provider, number, "How should drafts sync between devices?"), kind: "discussion", state: "open", answered: null, upvotes: 3, locked: false, category: { name: "Ideas", emoji: null, answerable: false } });

const pull = (provider: string, number: number, state: "open" | "closed" | "merged" = "open"): RepositoryReference => ({
  ...common(provider, number, "Keep the composer focused after a paste"),
  kind: "pull",
  state,
  draft: false,
  head: "fix/focus",
  base: "main",
  headSha: "abc123",
  headRepo: null,
});

export const sourceBoardContext = (provider: string): SourceControlReadContext => ({
  provider,
  instance: `${provider}.example.com`,
  directory: "/Users/dev/app",
  repositoryId: "repo-1",
  accountId: `${provider}#1`,
  bindingRevision: 1,
  primaryRemote: "origin",
});

export const sourceBoardVoteLabels: ChangeRequestVoteLabel[] = [
  {
    name: "Code-Review",
    values: [{ value: -1, description: "Needs work" }, { value: 0, description: "No score" }, { value: 1, description: "Looks good" }],
    defaultValue: 0,
    permitted: [-1, 0, 1],
    blocking: false,
    status: "neutral",
    votes: [],
  },
];

export type SourceBoardReplyState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  reference: RepositoryReference;
  voteLabels?: ChangeRequestVoteLabel[];
  onLatestRevision?: boolean;
};

export const sourceBoardReplyStates: readonly SourceBoardReplyState[] = [
  { id: "source-board-reply-issue", width: 520, direction: "ltr", reference: issue("github", 12) },
  { id: "source-board-reply-discussion", width: 520, direction: "ltr", reference: discussion("github", 11) },
  { id: "source-board-reply-pull", width: 520, direction: "ltr", reference: pull("github", 13) },
  { id: "source-board-reply-merged", width: 520, direction: "ltr", reference: pull("github", 14, "merged") },
  { id: "source-board-reply-thread", width: 520, direction: "ltr", reference: pull("gitlab", 15) },
  { id: "source-board-reply-votes", width: 520, direction: "ltr", reference: pull("gerrit", 16), voteLabels: sourceBoardVoteLabels },
  { id: "source-board-reply-older", width: 520, direction: "ltr", reference: pull("gerrit", 17), voteLabels: sourceBoardVoteLabels, onLatestRevision: false },
  { id: "source-board-reply-no-reviews", width: 520, direction: "ltr", reference: pull("forgejo", 18) },
  { id: "source-board-reply-narrow", width: 260, direction: "ltr", reference: pull("gitlab", 19) },
  { id: "source-board-reply-rtl", width: 520, direction: "rtl", reference: pull("github", 20) },
];

export const sourceBoardTrackerItem: TrackerItemSummary = {
  provider: "linear",
  id: "item-1",
  identifier: "ENG-42",
  title: "Keep the composer focused after a paste",
  url: "https://linear.app/acme/issue/ENG-42",
  state: { id: "todo", name: "Todo", category: "todo" },
};

export const sourceBoardTrackerDescriptor = (comments: boolean): TrackerDescriptor => ({
  id: "linear",
  name: "Linear",
  authMethods: ["oauth"],
  capabilities: {
    multipleAccounts: false,
    stateUpdate: true,
    children: false,
    labels: false,
    priority: false,
    fields: false,
    filters: { people: false, priority: false, saved: false },
    projectMapping: false,
    sessionComments: false,
    comments,
    hostAccess: false,
  },
  stateFilters: [],
  urlPatterns: [],
  identifierPattern: "[A-Z]+-\\d+",
});

export type SourceBoardTrackerReplyState = { id: string; width: number; comments: boolean };

export const sourceBoardTrackerReplyStates: readonly SourceBoardTrackerReplyState[] = [
  { id: "source-board-tracker-reply", width: 520, comments: true },
  { id: "source-board-tracker-reply-no-comments", width: 520, comments: false },
];
