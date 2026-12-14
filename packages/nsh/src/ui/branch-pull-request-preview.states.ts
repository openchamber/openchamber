import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { PullRequestStack, RepositoryChangeRequestReference, RepositoryReferenceDetail, SourceControlReadContext } from "@/lib/api/types";
import type { ChangeRequest } from "@/lib/source-control/types";

export const branchPreviewStates = ["ready", "error", "loading", "foreign", "no-stack", "rtl"] as const;
export type BranchPreviewState = typeof branchPreviewStates[number];
const identity = { provider: "fixture-review", instance: "review.example.test" };
const provider = unknownProviderDescriptor(identity.provider);
export const branchPreviewProvider = { ...provider, label: "Fixture review", features: {
  ...provider.features, branchHeads: true, referenceSearch: true, referenceDetail: true, revisions: true, changeRequestEdit: true,
} };
export const branchPreviewDirectory = (state: BranchPreviewState) => `/fixture/review/${state}`;
export function branchPreviewContext(state: BranchPreviewState): SourceControlReadContext {
  return { ...identity, directory: branchPreviewDirectory(state), repositoryId: `fixture-${state}`, accountId: "fixture-account", bindingRevision: 1, primaryRemote: "origin" };
}
export function branchPreviewRequest(state: BranchPreviewState): ChangeRequest {
  return {
    ...identity, id: "fixture-pull", number: 42, title: state === "rtl" ? "Перегляд змін із дуже довгою назвою у вузькій панелі" : "Keep the preview in sync",
    body: "Proposal for the branch preview.", url: "https://review.example.test/app/pull/42",
    project: { ...identity, id: "fixture-project", owner: "fixture", name: "app", url: "https://review.example.test/fixture/app" },
    state: "open", draft: false, head: "review/preview", base: "main", headSha: "revision-two", mergeable: true,
  };
}
export function branchPreviewReference(state: BranchPreviewState): RepositoryChangeRequestReference {
  const request = branchPreviewRequest(state);
  return {
    kind: "pull", provider: request.provider, number: request.number, title: request.title, url: request.url, body: request.body ?? "",
    bodyTruncated: false, createdAt: null, updatedAt: null, author: null,
    labels: [{ name: "fixtures", color: "773399" }], commentCount: 1,
    sourceRepo: { owner: request.project.owner, repo: request.project.name, source: "origin" }, projectId: request.project.id,
    state: request.state, draft: request.draft, head: request.head, base: request.base, headSha: request.headSha ?? "", headRepo: null,
  };
}
export const branchPreviewStack: PullRequestStack = {
  number: 42, base: "main", layers: [
    { number: 41, title: "Prepare the branch", url: "https://review.example.test/app/pull/41", state: "open", draft: false, head: "review/base" },
    { number: 42, title: "Keep the preview in sync", url: "https://review.example.test/app/pull/42", state: "open", draft: false, head: "review/preview" },
  ],
};
export const branchChecks = { state: "success", total: 2, success: 2, failure: 0, pending: 0 } as const;
export const branchPreviewDetail = (state: BranchPreviewState): RepositoryReferenceDetail => ({
  number: 42, body: "Complete description from the review host.", writeAccess: true, viewerCanUpdate: true, branchWriteAccess: true,
  comments: [], commentTotal: 0,
  pull: { reviewDecision: "approved", reviewers: [], additions: 3, deletions: 1, changedFiles: 1, checks: branchChecks,
    commits: [], commitTotal: 0, stack: state === "no-stack" ? null : undefined,
    revisions: [
      { number: 1, sha: "revision-one", createdAt: null, ref: "refs/changes/42/1", kind: "rework" },
      { number: 2, sha: "revision-two", createdAt: null, ref: "refs/changes/42/2", kind: "rework" },
    ],
  },
});
