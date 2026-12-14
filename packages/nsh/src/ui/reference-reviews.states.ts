import type { RepositoryReference, RepositoryReferenceDetail, SourceControlReadContext } from "@/lib/api/types";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlAuthStatus, SourceControlEmptyMutationResult, SourceControlMutationReceipt } from "@/lib/source-control/types";

type Pull = NonNullable<RepositoryReferenceDetail["pull"]>;

export type ReferenceReviewsFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  pull: Pull | null;
  linked?: boolean;
  dismiss?: "others" | "own";
  undismiss?: boolean;
  actions: boolean;
  viewer?: string;
  reviewersControl?: boolean;
  provider?: string;
};

export const REFERENCE_PROVIDER = "github";
const OWN_PROVIDER = "gitlab";

export const providerOf = (state: ReferenceReviewsFixtureState) => state.provider ?? (state.dismiss === "own" ? OWN_PROVIDER : REFERENCE_PROVIDER);

export const referenceContext: SourceControlReadContext = {
  provider: REFERENCE_PROVIDER,
  instance: "github.com",
  directory: "/workspace/openchamber",
  repositoryId: "repo_openchamber",
  accountId: "acc_viewer",
  bindingRevision: 1,
  primaryRemote: "origin",
};

export function contextOf(state: ReferenceReviewsFixtureState): SourceControlReadContext {
  return { ...referenceContext, provider: providerOf(state) };
}

export function referenceOf(state: ReferenceReviewsFixtureState): RepositoryReference {
  const reference: RepositoryReference = {
    kind: "pull",
    number: 1234,
    title: "Port the review actions",
    url: "https://github.com/example/openchamber/pull/1234",
    body: "",
    bodyTruncated: false,
    createdAt: null,
    updatedAt: null,
    author: { login: "author" },
    labels: [],
    commentCount: 0,
    sourceRepo: { owner: "example", repo: "openchamber", source: "origin" },
    provider: providerOf(state),
    state: "open",
    draft: false,
    head: "feature/reviews",
    base: "main",
    headSha: "abc123",
    headRepo: null,
  };
  if (state.linked) reference.linked = true;
  return reference;
}

export function descriptorOf(state: ReferenceReviewsFixtureState): SourceControlProviderDescriptor {
  const base = unknownProviderDescriptor(providerOf(state));
  return {
    ...base,
    capabilities: {
      reviewThreads: { start: true, reply: true, resolve: true },
      reviewDismiss: state.dismiss,
      reviewUndismiss: state.undismiss,
    },
  };
}

export function authStatusOf(state: ReferenceReviewsFixtureState): SourceControlAuthStatus | null {
  if (!state.viewer) return null;
  const user = { provider: providerOf(state), instance: "github.com", id: "u_viewer", username: state.viewer };
  return {
    provider: providerOf(state),
    instance: "github.com",
    status: "connected",
    connected: true,
    user,
    accounts: [{
      id: "acc_viewer",
      credentialId: "cred_viewer",
      credentialRevision: 1,
      providerUserId: "u_viewer",
      providerUserStatus: "available",
      user,
      current: true,
      source: "oauth",
      status: "valid",
    }],
  };
}

const person = (login: string) => ({ id: `id_${login}`, login });
const review = (id: string, login: string, state: "approved" | "changes_requested" | "commented" | "pending" | "dismissed") => ({
  id, state, author: { login }, submittedAt: "2026-11-30T10:00:00Z",
});

const pull = (extra: Partial<Pull>): Pull => ({
  reviewDecision: null,
  reviewers: [],
  additions: 10,
  deletions: 2,
  changedFiles: 3,
  commits: [],
  commitTotal: 1,
  ...extra,
});

const reviewed = pull({
  reviewDecision: "changes_requested",
  reviewers: [person("alice"), person("bob"), person("carol"), person("viewer")],
  reviewerStates: [{ ...person("dave"), state: "pending" }],
  reviews: [
    review("r1", "alice", "approved"),
    review("r2", "bob", "changes_requested"),
    review("r3", "carol", "dismissed"),
    review("r4", "viewer", "approved"),
  ],
  canDismissReviews: true,
});

const history = pull({
  reviewers: [],
  reviewerStates: [{ ...person("mona"), state: "pending" }, { ...person("lisa"), state: "pending" }],
  reviews: [
    review("r7", "mona", "dismissed"),
    review("r6", "mona", "approved"),
    review("r8", "lisa", "approved"),
    review("r9", "lisa", "dismissed"),
  ],
  canDismissReviews: true,
});

const unread = pull({ reviewers: [person("alice"), person("bob")] });

export const referenceReviewsStates: readonly ReferenceReviewsFixtureState[] = [
  { id: "reference-reviews-others", width: 520, direction: "ltr", pull: reviewed, dismiss: "others", undismiss: true, actions: true, viewer: "viewer" },
  { id: "reference-reviews-own", width: 520, direction: "ltr", pull: reviewed, dismiss: "own", actions: true, viewer: "viewer" },
  { id: "reference-reviews-read-only", width: 520, direction: "ltr", pull: reviewed, actions: false },
  { id: "reference-reviews-linked", width: 520, direction: "ltr", pull: reviewed, linked: true, dismiss: "others", actions: true, viewer: "viewer" },
  { id: "reference-reviews-approved", width: 520, direction: "ltr", pull: pull({ reviewDecision: "approved", reviews: [review("r1", "alice", "approved")] }), actions: false },
  { id: "reference-reviews-required", width: 520, direction: "ltr", pull: pull({ reviewDecision: "review_required", reviews: [], reviewerStates: [] }), actions: false, reviewersControl: true },
  { id: "reference-reviews-none", width: 520, direction: "ltr", pull: null, actions: false },
  { id: "reference-reviews-history", width: 520, direction: "ltr", pull: history, dismiss: "others", undismiss: true, actions: true, viewer: "viewer" },
  { id: "reference-reviews-refused", width: 520, direction: "ltr", pull: { ...reviewed, canDismissReviews: false }, dismiss: "others", undismiss: true, actions: true, viewer: "viewer" },
  { id: "reference-reviews-unread", width: 520, direction: "ltr", pull: unread, actions: false },
  { id: "reference-reviews-no-viewer", width: 520, direction: "ltr", pull: reviewed, provider: "bitbucket", dismiss: "others", undismiss: true, actions: true },
  { id: "reference-reviews-no-mode", width: 520, direction: "ltr", pull: reviewed, provider: "gitea", actions: true, viewer: "viewer" },
  { id: "reference-reviews-narrow", width: 220, direction: "ltr", pull: reviewed, dismiss: "others", undismiss: true, actions: true, viewer: "viewer" },
  { id: "reference-reviews-rtl", width: 520, direction: "rtl", pull: reviewed, dismiss: "others", undismiss: true, actions: true, viewer: "viewer" },
];

export const dismissReceipt: SourceControlMutationReceipt<SourceControlEmptyMutationResult> = {
  status: "succeeded",
  actor: { provider: REFERENCE_PROVIDER, instance: "github.com", providerAccountId: "u_viewer" },
  target: { repositoryId: "repo_openchamber", bindingRevision: 1, primaryRemote: "origin", project: { id: "p1", owner: "example", name: "openchamber" }, number: 1234 },
  replayed: false,
  result: {},
};
