import type { ReviewDraftComment, ReviewPerson, ReviewThread } from "@/lib/source-control/types";

export type ReviewFlags = {
  canWrite: boolean;
  reply: boolean;
  resolve: boolean;
  hang?: boolean;
};

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export type ReviewAvatarState = Frame & { person: ReviewPerson | null };

export type ReviewDraftCardState = Frame & {
  comment: ReviewDraftComment;
  fileLabel: string;
  maxWidth?: number;
  review: ReviewFlags;
};

export type ReviewThreadCardState = Frame & {
  thread: ReviewThread;
  maxWidth?: number;
  review: ReviewFlags;
};

export const REVIEW_CARD_WIDTH = 360;
export const REVIEW_CARD_NARROW = 220;

const HOUR = 60 * 60 * 1000;
const loadedAt = Date.now();
const ago = (ms: number) => new Date(loadedAt - ms).toISOString();

const mona: ReviewPerson = { login: "mona" };
const octocat: ReviewPerson = { login: "octocat" };
const longLogin: ReviewPerson = { login: "a-reviewer-with-a-rather-long-handle-on-the-forge" };

const FULL: ReviewFlags = { canWrite: true, reply: true, resolve: true };
const READ_ONLY: ReviewFlags = { canWrite: false, reply: true, resolve: true };
const NO_API: ReviewFlags = { canWrite: true, reply: false, resolve: false };
const HANGING: ReviewFlags = { canWrite: true, reply: true, resolve: true, hang: true };

const SHORT_BODY = "This needs a **test** for the `expired` token case.";
const LONG_BODY =
  "Тут варто перевірити, що сесія не падає, коли токен прострочений, і що користувач бачить зрозуміле повідомлення. The retry loop also never gives up when the forge answers 502, so a long outage keeps the request open for good.";

const draft = (patch: Partial<ReviewDraftComment> = {}): ReviewDraftComment => ({
  id: "D1",
  path: "src/login.ts",
  side: "new",
  line: 12,
  startLine: 10,
  body: SHORT_BODY,
  author: mona,
  ...patch,
});

const thread = (patch: Partial<ReviewThread> = {}): ReviewThread => ({
  id: "T1",
  path: "src/login.ts",
  side: "new",
  line: 12,
  startLine: null,
  resolved: false,
  canReply: true,
  canResolve: true,
  comments: [{ id: "C1", body: SHORT_BODY, createdAt: ago(3 * HOUR), url: "https://forge.example.com/c/1", author: octocat }],
  ...patch,
});

const replies = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `R${index + 1}`,
    body: index === 0 ? "Added one in `login.test.ts`." : `Follow-up ${index + 1}: looks good now.`,
    createdAt: ago((index + 1) * 26 * HOUR),
    url: `https://forge.example.com/c/r${index + 1}`,
    author: index % 2 === 0 ? mona : octocat,
  }));

const withReplies = (count: number, body = SHORT_BODY) => [
  { id: "C1", body, createdAt: ago(9 * 24 * HOUR), url: "https://forge.example.com/c/1", author: octocat },
  ...replies(count),
];

const FILE_LABEL = "src/login.ts";

export const reviewAvatarStates: readonly ReviewAvatarState[] = [
  { id: "review-cards-avatar-initial", width: REVIEW_CARD_WIDTH, direction: "ltr", person: mona },
  { id: "review-cards-avatar-none", width: REVIEW_CARD_WIDTH, direction: "ltr", person: null },
  { id: "review-cards-avatar-rtl", width: REVIEW_CARD_WIDTH, direction: "rtl", person: octocat },
];

export const reviewDraftCardStates: readonly ReviewDraftCardState[] = [
  { id: "review-cards-draft-base", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft(), fileLabel: FILE_LABEL, review: FULL },
  { id: "review-cards-draft-read-only", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft(), fileLabel: FILE_LABEL, review: READ_ONLY },
  { id: "review-cards-draft-no-author", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft({ author: null }), fileLabel: FILE_LABEL, review: FULL },
  { id: "review-cards-draft-whole-file", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft({ line: null, startLine: null }), fileLabel: FILE_LABEL, review: FULL },
  { id: "review-cards-draft-long", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft({ body: LONG_BODY }), fileLabel: FILE_LABEL, review: FULL },
  { id: "review-cards-draft-max-width", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft(), fileLabel: FILE_LABEL, maxWidth: 260.6, review: FULL },
  { id: "review-cards-draft-max-width-floor", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft(), fileLabel: FILE_LABEL, maxWidth: 120, review: FULL },
  { id: "review-cards-draft-hanging", width: REVIEW_CARD_WIDTH, direction: "ltr", comment: draft(), fileLabel: FILE_LABEL, review: HANGING },
  { id: "review-cards-draft-narrow", width: REVIEW_CARD_NARROW, direction: "ltr", comment: draft({ body: LONG_BODY }), fileLabel: FILE_LABEL, review: FULL },
  { id: "review-cards-draft-rtl", width: REVIEW_CARD_WIDTH, direction: "rtl", comment: draft(), fileLabel: FILE_LABEL, review: FULL },
];

export const reviewThreadCardStates: readonly ReviewThreadCardState[] = [
  { id: "review-cards-thread-base", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread(), review: FULL },
  { id: "review-cards-thread-replies", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread({ outdated: true, comments: withReplies(2) }), review: FULL },
  { id: "review-cards-thread-just-now", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread({ comments: [{ id: "C1", body: SHORT_BODY, createdAt: ago(0), url: "https://forge.example.com/c/1", author: null }] }), review: FULL },
  { id: "review-cards-thread-resolved", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread({ resolved: true, comments: withReplies(1) }), review: FULL },
  { id: "review-cards-thread-resolved-many", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread({ resolved: true, outdated: true, comments: withReplies(3, LONG_BODY) }), review: FULL },
  { id: "review-cards-thread-resolved-alone", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread({ resolved: true }), review: FULL },
  { id: "review-cards-thread-read-only", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread({ canReply: false, canResolve: false }), review: FULL },
  { id: "review-cards-thread-no-api", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread(), review: NO_API },
  { id: "review-cards-thread-long", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread({ comments: withReplies(1, LONG_BODY).map((comment, index) => (index === 0 ? { ...comment, author: longLogin } : comment)) }), review: FULL },
  { id: "review-cards-thread-max-width", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread(), maxWidth: 280, review: FULL },
  { id: "review-cards-thread-hanging", width: REVIEW_CARD_WIDTH, direction: "ltr", thread: thread(), review: HANGING },
  { id: "review-cards-thread-narrow", width: REVIEW_CARD_NARROW, direction: "ltr", thread: thread({ outdated: true, comments: withReplies(1) }), review: FULL },
  { id: "review-cards-thread-resolved-narrow", width: REVIEW_CARD_NARROW, direction: "ltr", thread: thread({ resolved: true, outdated: true, comments: withReplies(2) }), review: FULL },
  { id: "review-cards-thread-rtl", width: REVIEW_CARD_WIDTH, direction: "rtl", thread: thread({ outdated: true, comments: withReplies(1) }), review: FULL },
  { id: "review-cards-thread-resolved-rtl", width: REVIEW_CARD_WIDTH, direction: "rtl", thread: thread({ resolved: true, comments: withReplies(1) }), review: FULL },
];

export const cardTestID = (stateID: string) => `${stateID}-card`;
