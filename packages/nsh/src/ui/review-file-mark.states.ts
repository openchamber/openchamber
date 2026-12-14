import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { ChangeRequestReviewState, ReviewDraftComment, ReviewPerson, ReviewThread } from "@/lib/source-control/types";

type ReviewFileMarkState = {
  id: `review-file-mark-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    path: string;
    review?: Pick<ChangeRequestReview, "state" | "readFailed">;
  };
  mark: "none" | "warning" | 1 | 2 | 3;
};

const PATH = "packages/ui/src/components/views/diffView/MultiFileDiffEntry.tsx";
const OTHER_PATH = "packages/ui/src/components/views/diffView/DiffFileNavigation.tsx";
const PORTRAIT = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#4a6486" d="M0 0h16v16H0z"/><circle fill="#e1ceb2" cx="8" cy="6" r="3"/><path fill="#e1ceb2" d="M2 16a6 6 0 0 1 12 0z"/></svg>',
)}`;

function draft(id: string, author: ReviewPerson | null, path = PATH): ReviewDraftComment {
  return { id, author, path, side: "new", line: 42, startLine: null, body: "Could this be shared?" };
}

function thread(id: string, author: ReviewPerson | null, overrides: Partial<ReviewThread> = {}): ReviewThread {
  return {
    id,
    path: PATH,
    side: "new",
    line: 42,
    startLine: null,
    resolved: false,
    canReply: true,
    canResolve: true,
    comments: [{ id: `${id}-comment`, author, body: "This can be shared.", createdAt: "2026-02-01T12:00:00Z", url: "" }],
    ...overrides,
  };
}

function review(threads: ReviewThread[], comments: ReviewDraftComment[] = []): ChangeRequestReviewState {
  return {
    threads,
    draft: comments.length ? { id: "draft", body: "", comments } : null,
    viewerIsAuthor: false,
    headSha: "abc123",
    truncated: false,
  };
}

const alex = { login: "alexander-maintaining-the-diff-navigation-and-review-tooling" };
const robin = { login: "robin" };
const willow = thread("reply", { login: "willow" }).comments[0];
const capped = review(
  [
    thread("first", { login: "betty", avatarUrl: PORTRAIT }),
    thread("second", { login: "cam", avatarUrl: PORTRAIT }),
    thread("fourth-author", { login: "zoe" }),
    thread("other-file", { login: "owen" }, { path: OTHER_PATH }),
    thread("resolved", { login: "ross" }, { resolved: true }),
    thread("outdated", { login: "taylor" }, { outdated: true }),
  ],
  [draft("draft-first", alex), draft("draft-repeat", alex), draft("draft-other-file", robin, OTHER_PATH)],
);
const empty = review([]);
const two = review([thread("photo", { login: "cam", avatarUrl: PORTRAIT })], [draft("local", alex)]);

function state(
  name: string,
  mark: ReviewFileMarkState["mark"],
  data?: ChangeRequestReviewState | null,
  { width = 112, direction = "ltr", readFailed = false }: { width?: number; direction?: "ltr" | "rtl"; readFailed?: boolean } = {},
): ReviewFileMarkState {
  return {
    id: `review-file-mark-${name}`,
    width,
    direction,
    props: { path: PATH, review: data === undefined ? undefined : { state: data, readFailed } },
    mark,
  };
}

export const reviewFileMarkStates: readonly ReviewFileMarkState[] = [
  state("no-context", "none"),
  state("loading", "none", null),
  state("empty", "none", empty),
  state("filtered-out", "none", review([
    thread("other-path", robin, { path: OTHER_PATH }),
    thread("resolved", robin, { resolved: true }),
    thread("outdated", robin, { outdated: true }),
  ], [draft("other-path", robin, OTHER_PATH)])),
  state("warning", "warning", null, { readFailed: true }),
  state("stale-empty", "none", empty, { readFailed: true }),
  state("stale-comments", 2, two, { readFailed: true }),
  state("one-thread", 1, review([thread("thread", robin, { outdated: false })])),
  state("one-draft", 1, review([], [draft("local", alex)])),
  state("unknown-author", 1, review([thread("no-first-comment", null, { comments: [] })], [draft("anonymous", null)])),
  state("same-author", 1, review([
    thread("duplicate", robin, { comments: [...thread("first-comment", robin).comments, willow] }),
  ], [draft("local", { ...robin, avatarUrl: PORTRAIT })])),
  state("two-authors", 2, two),
  state("capped", 3, capped),
  state("narrow", 3, capped, { width: 32 }),
  state("rtl", 3, capped, { direction: "rtl" }),
];
