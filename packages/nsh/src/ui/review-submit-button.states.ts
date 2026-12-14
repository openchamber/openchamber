import type { ChangeRequestReviewState } from "@/lib/source-control/review-types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { ChangeRequestVoteLabel } from "@/lib/source-control/types";

export type ReviewSubmitReviewData = {
  state: ChangeRequestReviewState | null;
  readFailed: boolean;
  canWrite: boolean;
};

export type ReviewSubmitState = {
  id: string;
  kind: "form" | "button";
  width: number;
  direction: "ltr" | "rtl";
  provider: string;
  review: ReviewSubmitReviewData;
  voteLabels?: ChangeRequestVoteLabel[];
};

const descriptor = (id: string, features: Partial<SourceControlProviderDescriptor["features"]>): SourceControlProviderDescriptor => {
  const base = unknownProviderDescriptor(id);
  return { ...base, label: id, features: { ...base.features, reviewDrafts: true, ...features } };
};

export const reviewSubmitDescriptors: readonly SourceControlProviderDescriptor[] = [
  descriptor("review-verdict", { reviews: true }),
  descriptor("review-author", { reviews: true, authorCanReview: true }),
  descriptor("review-votes", { reviews: true, reviewModel: "votes" }),
  descriptor("review-draft-only", { reviews: false }),
];

const comment = (id: string, line: number, body: string) => ({ id, path: "src/app.ts", side: "new" as const, line, startLine: null, body, author: null });

const reviewState = (comments: number, extra: Partial<ChangeRequestReviewState> = {}): ChangeRequestReviewState => ({
  viewerIsAuthor: false,
  headSha: "abc",
  truncated: false,
  threads: [],
  draft: comments > 0 ? { id: "R", body: "", comments: Array.from({ length: comments }, (_, index) => comment(String(index + 1), index + 1, "Rename this")) } : null,
  ...extra,
});

const data = (state: ChangeRequestReviewState | null, extra: Partial<ReviewSubmitReviewData> = {}): ReviewSubmitReviewData => ({
  state,
  readFailed: false,
  canWrite: true,
  ...extra,
});

const VOTE_LABELS: ChangeRequestVoteLabel[] = [
  {
    name: "Code-Review",
    values: [
      { value: -1, description: "I would prefer this is not merged as is" },
      { value: 0, description: "No score" },
      { value: 1, description: "Looks good to me, but someone else must approve" },
    ],
    defaultValue: 0,
    permitted: [-1, 0, 1],
    blocking: false,
    status: "neutral",
    votes: [],
  },
];

const state = (
  id: string,
  kind: "form" | "button",
  provider: string,
  review: ReviewSubmitReviewData,
  extra: { width?: number; direction?: "ltr" | "rtl"; voteLabels?: ChangeRequestVoteLabel[] } = {},
): ReviewSubmitState => ({
  id,
  kind,
  width: extra.width ?? (kind === "form" ? 520 : 240),
  direction: extra.direction ?? "ltr",
  provider,
  review,
  voteLabels: extra.voteLabels,
});

export const reviewSubmitStates: readonly ReviewSubmitState[] = [
  state("review-form-verdict", "form", "review-verdict", data(reviewState(2))),
  state("review-form-one", "form", "review-verdict", data(reviewState(1))),
  state("review-form-no-draft", "form", "review-verdict", data(reviewState(0))),
  state("review-form-author", "form", "review-verdict", data(reviewState(2, { viewerIsAuthor: true }))),
  state("review-form-author-can", "form", "review-author", data(reviewState(0, { viewerIsAuthor: true }))),
  state("review-form-votes", "form", "review-votes", data(reviewState(1)), { voteLabels: VOTE_LABELS }),
  state("review-form-draft-only", "form", "review-draft-only", data(reviewState(2))),
  state("review-form-denied", "form", "review-draft-only", data(reviewState(2), { canWrite: false })),
  state("review-form-read-failed", "form", "review-draft-only", data(null, { readFailed: true })),
  state("review-form-truncated", "form", "review-verdict", data(reviewState(3, { truncated: true }))),
  state("review-form-narrow", "form", "review-verdict", data(reviewState(2)), { width: 260 }),
  state("review-form-rtl", "form", "review-verdict", data(reviewState(2)), { direction: "rtl" }),
  state("review-button-drafts", "button", "review-verdict", data(reviewState(2))),
  state("review-button-empty", "button", "review-verdict", data(reviewState(0))),
  state("review-button-hidden", "button", "review-draft-only", data(reviewState(0))),
  state("review-button-denied", "button", "review-draft-only", data(reviewState(2), { canWrite: false })),
  state("review-button-read-failed", "button", "review-draft-only", data(null, { readFailed: true })),
];
