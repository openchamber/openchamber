import type { RepositoryChangeRequestReference, RepositoryReferenceDetail, TrackerItem } from "@/lib/api/types";
import type { SourceControlBindingRead, SourceControlReadContext } from "@/lib/source-control/types";

const directory = "/work/app";
const repo = "https://github.com/acme/app";
const repoUrl = `${repo}/pull/42`;
const trackerUrl = "https://linear.app/acme/issue/APP-42/fix-settings";

export const trackerItemViewStates = [
  { id: "tracker-item-view", variant: "unknown", url: "https://example.test/path", width: 620, rtl: false },
  { id: "tracker-item-view-tracker-loading", variant: "tracker-loading", url: trackerUrl, width: 620, rtl: false },
  { id: "tracker-item-view-tracker-failed", variant: "tracker-failed", url: trackerUrl, width: 620, rtl: false },
  { id: "tracker-item-view-tracker-disconnected", variant: "tracker-disconnected", url: trackerUrl, width: 620, rtl: false },
  { id: "tracker-item-view-tracker-ready", variant: "tracker-ready", url: trackerUrl, width: 620, rtl: false },
  { id: "tracker-item-view-tracker-rtl", variant: "tracker-rtl", url: trackerUrl, width: 360, rtl: true },
  { id: "tracker-item-view-repository", variant: "repository", url: repoUrl, width: 620, rtl: false },
  { id: "tracker-item-view-repository-foreign", variant: "repository-foreign", url: repoUrl, width: 360, rtl: false },
  { id: "tracker-item-view-repository-linked", variant: "repository-linked", url: repoUrl, width: 620, rtl: false },
  { id: "tracker-item-view-repository-loading", variant: "repository-loading", url: repoUrl, width: 620, rtl: false },
  { id: "tracker-item-view-repository-error", variant: "repository-error", url: repoUrl, width: 620, rtl: false },
  { id: "tracker-item-view-repository-missing", variant: "repository-missing", url: repoUrl, width: 620, rtl: false },
  { id: "tracker-item-view-discovery-failed", variant: "discovery-failed", url: repoUrl, width: 360, rtl: false },
] as const;

export type TrackerViewState = typeof trackerItemViewStates[number];
export const trackerFailure = "Tracker request failed.";
export const repositoryFailure = "Repository lookup failed.";
export const fixtureDirectory = directory;
export const fixturePanel = "/work/current";
export const fixtureTab = "tracker-view";
export const fixtureTrackerItem: TrackerItem = {
  provider: "linear", id: "APP-42", identifier: "APP-42", url: trackerUrl,
  title: "Align the settings header",
  state: { id: "current", name: "In Progress", category: "in-progress" },
  description: "Match the settings header in every layout.",
  comments: [],
};
export const fixturePull: RepositoryChangeRequestReference = {
  provider: "github", kind: "pull", number: 42, url: repoUrl, title: "Adjust settings alignment",
  state: "open", draft: false, head: "align", base: "main", headSha: "b".repeat(40), headRepo: null,
  sourceRepo: { owner: "acme", repo: "app", source: "github" },
  body: "Align the header and keep the quick actions visible.", bodyTruncated: false, commentCount: 0,
  labels: [], createdAt: null, updatedAt: null, author: null,
};
export const fixtureDetail: RepositoryReferenceDetail = {
  number: 42, body: fixturePull.body, writeAccess: true, comments: [], commentTotal: 0,
  pull: { reviewDecision: null, reviewers: [], additions: 2, deletions: 1, changedFiles: 1, commits: [], commitTotal: 1 },
};

export const fixtureContext: SourceControlReadContext = {
  provider: "github", instance: "github.com", accountId: "fixture",
  directory, repositoryId: "fixture", primaryRemote: "origin", bindingRevision: 1,
};
export const fixtureBinding: SourceControlBindingRead = {
  status: "bound", revision: 1,
  repository: {
    repositoryId: "fixture", configRevision: "fixture", bare: false,
    remotes: [{ name: "origin", fetch: { displayUrl: repo, fingerprint: "fixture" }, push: { displayUrl: repo, fingerprint: "fixture" } }],
  },
  binding: {
    repositoryId: "fixture", configRevision: "fixture", revision: 1, state: "bound",
    providers: [{ provider: "github", instance: "github.com", accountId: "fixture", primaryRemote: "origin", readiness: "ready", endpoint: { displayUrl: repo, fingerprint: "fixture" }, repository: { owner: "acme", name: "app" } }],
    remotes: [], auxiliary: [],
  },
};
