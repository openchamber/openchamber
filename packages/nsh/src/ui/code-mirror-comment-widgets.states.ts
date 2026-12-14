import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

const draft = (id: string, startLine: number, endLine: number, text: string): InlineCommentDraft => ({
  id,
  sessionKey: "ses_widgets",
  source: "file",
  fileLabel: "src/lib/session.ts",
  startLine,
  endLine,
  code: "const cached = readCache(sessionId);",
  language: "typescript",
  text,
  createdAt: 1_760_000_000_000,
});

export type CodeMirrorCommentWidgetsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  drafts: InlineCommentDraft[];
  editingDraftId: string | null;
  selection: { start: number; end: number } | null;
  isDragging: boolean;
};

const drafts = [draft("first", 3, 5, "Why not reuse the cached value?"), draft("second", 12, 12, "Rename this to sessionCache")];

export const codeMirrorCommentWidgetsStates: readonly CodeMirrorCommentWidgetsState[] = [
  { id: "code-mirror-comment-widgets-cards", width: 560, direction: "ltr", drafts, editingDraftId: null, selection: null, isDragging: false },
  { id: "code-mirror-comment-widgets-editing", width: 560, direction: "ltr", drafts, editingDraftId: "second", selection: { start: 20, end: 18 }, isDragging: false },
  { id: "code-mirror-comment-widgets-selection", width: 560, direction: "ltr", drafts: [], editingDraftId: null, selection: { start: 9, end: 7 }, isDragging: false },
  { id: "code-mirror-comment-widgets-dragging", width: 560, direction: "ltr", drafts: [], editingDraftId: null, selection: { start: 9, end: 7 }, isDragging: true },
  { id: "code-mirror-comment-widgets-rtl", width: 560, direction: "rtl", drafts: [draft("rtl", 1, 2, "لماذا لا نعيد استخدام القيمة المخزنة؟")], editingDraftId: null, selection: null, isDragging: false },
];
