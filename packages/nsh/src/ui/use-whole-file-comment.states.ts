import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import type { ReviewDraftComment, ReviewThread } from "@/lib/source-control/types";
import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

type Review = Pick<ChangeRequestReview, "state" | "readFailed" | "fileComments" | "canWrite"> & { accept?: boolean };

export type WholeFileCase = {
  id: string;
  fileLabel: string;
  width: number;
  direction: "ltr" | "rtl";
  drafts: InlineCommentDraft[];
  source?: "diff" | "file";
  origin?: DiffCommentOrigin;
  open?: boolean;
  editing?: boolean;
  attachRefused?: boolean;
  review?: Review;
};

export const wholeFileWorkspace = "/workspace";
export const wholeFileSession = "ses_whole_file_fixture";
export const wholeFileDraftText = "Keep the public name stable.";

function fileCase(name: string, overrides: Partial<WholeFileCase> = {}): WholeFileCase {
  return { id: `use-whole-file-comment-${name}`, fileLabel: `src/${name}.ts`, width: 420, direction: "ltr", drafts: [], ...overrides };
}

export function wholeFileDraft(state: WholeFileCase, id: string, options: Partial<InlineCommentDraft> = {}): InlineCommentDraft {
  return {
    id, sessionKey: wholeFileSession, source: state.source ?? "diff", origin: state.origin, fileLabel: state.fileLabel,
    startLine: 0, endLine: 0, code: "", language: "", text: wholeFileDraftText, createdAt: 1, ...options,
  };
}

function withDrafts(name: string, options: Partial<WholeFileCase> = {}): WholeFileCase {
  const state = fileCase(name, options);
  return { ...state, drafts: [
    wholeFileDraft(state, `${name}-whole`),
    wholeFileDraft(state, `${name}-line`, { startLine: 7, endLine: 9, text: "Line draft excluded" }),
    wholeFileDraft(state, `${name}-other-source`, { source: state.source === "file" ? "diff" : "file", text: "Other source excluded" }),
    wholeFileDraft(state, `${name}-other-origin`, { origin: { kind: "commit", hash: "abc123" }, text: "Other origin excluded" }),
  ] };
}

function thread(path: string, id: string, body: string, options: Partial<ReviewThread> = {}): ReviewThread {
  return {
    id, path, side: "new", line: null, startLine: null, resolved: false, canReply: false, canResolve: false, ...options,
    comments: [{ id: `${id}-comment`, body, createdAt: "2024-01-01T12:00:00Z", url: "", author: { login: "alex" } }],
  };
}

function reviewCase(name: string, options: Partial<WholeFileCase> = {}, reviewOptions: Partial<Review> = {}): WholeFileCase {
  const state = withDrafts(name, options);
  const path = state.fileLabel;
  const comment = (id: string, body: string, extra: Partial<ReviewDraftComment> = {}): ReviewDraftComment => ({
    id, path, side: "new", line: null, startLine: null, body, author: { login: "alex" }, ...extra,
  });
  return { ...state, review: {
    fileComments: true, canWrite: true, readFailed: false,
    state: {
      viewerIsAuthor: false, headSha: "abc123", truncated: false,
      draft: { id: "draft", body: "", comments: [
        comment("whole", "Draft for the review"),
        comment("line", "Line review draft excluded", { line: 3 }),
        comment("elsewhere", "Other path excluded", { path: "other.ts" }),
      ] },
      threads: [
        thread(path, "whole", "Whole-file thread"),
        thread(path, "not-outdated", "Whole-file thread after a push", { outdated: false }),
        thread(path, "outdated", "Outdated thread excluded", { outdated: true }),
        thread(path, "line", "Line thread excluded", { line: 4 }),
        thread("other.ts", "other-path", "Other thread excluded"),
      ],
    },
    ...reviewOptions,
  } };
}

export const wholeFileCases = [
  fileCase("empty"),
  fileCase("open", { open: true }),
  withDrafts("attached", { source: "file" }),
  withDrafts("editing", { open: true, editing: true, origin: { kind: "working-tree" } }),
  fileCase("attach-refused", { open: true, attachRefused: true }),
  reviewCase("review-cards"),
  reviewCase("review-write", { open: true }, { state: null }),
  reviewCase("review-refused", { open: true }, { state: null, accept: false }),
  reviewCase("review-no-write", { open: true }, { state: null, canWrite: false }),
  reviewCase("review-no-file-comments", { open: true }, { state: null, fileComments: false }),
  reviewCase("review-editing-agent", { open: true, editing: true }, { state: null }),
  reviewCase("review-unavailable", {}, { state: null, readFailed: true }),
  reviewCase("review-stale", {}, { readFailed: true }),
  fileCase("narrow", { open: true, width: 245, fileLabel: "src/Архів планів до наступного випуску.ts" }),
  fileCase("rtl", { open: true, direction: "rtl", fileLabel: "src/ملاحظات الإصدار.ts" }),
];

export function wholeFileCasesFor(selected?: string) {
  return selected ? wholeFileCases.filter(({ id }) => id === selected) : wholeFileCases;
}

export function wholeFileColumns(cases: readonly WholeFileCase[]) {
  const split = Math.ceil(cases.length / 3);
  return [cases.slice(0, split), cases.slice(split, split * 2), cases.slice(split * 2)];
}

export function wholeFileReview(state: WholeFileCase, onAdd: ChangeRequestReview["addComment"]): ChangeRequestReview | null {
  if (!state.review) return null;
  return {
    ...state.review,
    addComment: onAdd,
    updateComment: async () => true,
    deleteComment: async () => true,
    submit: async () => true,
    discard: async () => true,
    attachThread: () => {},
  };
}
