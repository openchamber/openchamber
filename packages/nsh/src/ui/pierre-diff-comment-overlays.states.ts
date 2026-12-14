import { toPierreAnnotationId } from "@/components/comments/PierreDiffCommentUtils";
import type { PierreAnnotationData, ReviewLineItem } from "@/components/comments/PierreDiffCommentUtils";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

export const FILE = "src/session/review.ts";
type SelectedLineRange = Extract<PierreAnnotationData, { type: "new" }>["selection"];
export const RANGE: SelectedLineRange = { start: 17, end: 15, side: "additions" };
export const SELECTED_STYLE = "#a8b6ff45";
export const EXCERPT = { startLine: 15, lines: ["const state = latest();", "return state;"] };

const SAVED: InlineCommentDraft = {
  id: "saved", sessionKey: "fixture", source: "diff", fileLabel: FILE,
  startLine: 4, endLine: 7, side: "original", code: "return previous;", language: "ts", text: "Check the earlier result.", createdAt: 1700000000000,
};
const LATEST = { ...SAVED, id: "latest", side: "modified" as const, startLine: 12, endLine: 14, text: "Залишмо цей шлях і додаймо перевірку, що повторний запит бере свіжий результат, коли відповідь зʼявляється пізніше." };
const REVIEW: readonly ReviewLineItem[] = [
  {
    id: "draft", kind: "draft", lineNumber: 18, side: "additions",
    comment: { id: "draft", path: FILE, side: "new", line: 18, startLine: 15, body: "Use the latest result.", author: { login: "mona" } },
  },
  {
    id: "thread", kind: "thread", lineNumber: 24, side: "additions",
    thread: {
      id: "thread", path: FILE, side: "new", line: 24, startLine: null, resolved: true, canReply: false, canResolve: false,
      comments: [{ id: "comment", body: "Already covered here.", createdAt: "2030-01-01T00:00:00Z", url: "", author: { login: "mona" } }],
    },
  },
];

const succeed = async () => true;
export const fixtureReview: ChangeRequestReview = {
  state: null, readFailed: false, fileComments: true, canWrite: true, addComment: succeed,
  updateComment: succeed, deleteComment: succeed, attachThread: () => undefined, submit: succeed, discard: succeed,
};

type State = {
  id: string;
  width: number;
  direction?: "rtl";
  drafts?: InlineCommentDraft[];
  selection?: SelectedLineRange;
  editingDraftId?: string;
  commentText?: string;
  review?: boolean;
  reviewItems?: boolean;
  missing?: boolean;
  tone?: boolean;
  targetWidth?: number;
  inset?: number;
  refused?: boolean;
};

export const overlayID = (state: string) => `pierre-diff-comment-overlays-${state}`;
export const EDIT_TEXT = "Check the earlier result and update the fixture.";

export const pierreDiffCommentOverlaysStates: readonly State[] = [
  { id: "empty", width: 440 },
  { id: "saved", width: 440, drafts: [SAVED, LATEST], targetWidth: 400 },
  { id: "editing-original", width: 440, drafts: [SAVED], editingDraftId: SAVED.id, commentText: EDIT_TEXT, selection: RANGE, tone: true },
  { id: "editing-modified", width: 440, drafts: [LATEST], editingDraftId: LATEST.id, commentText: LATEST.text },
  { id: "new", width: 440, selection: RANGE, tone: true },
  { id: "refused", width: 440, selection: RANGE, refused: true },
  { id: "review", width: 440, drafts: [SAVED], selection: RANGE, review: true, reviewItems: true },
  { id: "no-review", width: 440, reviewItems: true },
  { id: "missing", width: 440, drafts: [SAVED], selection: RANGE, review: true, reviewItems: true, missing: true },
  { id: "narrow", width: 225, targetWidth: 175, selection: RANGE, direction: "rtl", commentText: LATEST.text },
  { id: "right-edge", width: 440, inset: 188, targetWidth: 390, drafts: [LATEST] },
  { id: "fallback", width: 440, targetWidth: 0, inset: 440, drafts: [SAVED] },
];

export function overlayFixture(state: State) {
  const drafts = state.drafts ?? [];
  const reviewItems = state.reviewItems ? REVIEW : [];
  const review = state.review ? fixtureReview : null;
  const selection = state.selection ?? null;
  const ids = drafts.map((draft) => toPierreAnnotationId({ type: "saved", draft }));
  if (selection && !state.editingDraftId) ids.push(toPierreAnnotationId({ type: "new", selection }));
  for (const item of reviewItems) ids.push(toPierreAnnotationId({ type: "review", id: item.id }));
  return { drafts, reviewItems, review, selection, ids: state.missing ? [] : ids };
}
