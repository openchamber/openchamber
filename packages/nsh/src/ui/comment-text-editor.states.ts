export type CommentTextEditorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    value: string;
    placeholder: string;
    enterSubmits: boolean;
    maxLines?: number;
    "aria-label"?: string;
  };
};

const PLACEHOLDER = "Add a comment…";
const NOTE = "This branch reads the old config before the migration runs.";
const PARAGRAPHS = "First, the cache is read before the lock is taken.\nSecond, the lock is released on every early return.\nThird, the retry loop never waits.\nFourth, the error is swallowed.\nFifth, the test only covers the happy path.\nSixth, nothing logs the failure.";

export const commentTextEditorStates: readonly CommentTextEditorState[] = [
  { id: "comment-text-editor-empty", width: 360, direction: "ltr", props: { value: "", placeholder: PLACEHOLDER, enterSubmits: true } },
  { id: "comment-text-editor-filled", width: 360, direction: "ltr", props: { value: NOTE, placeholder: PLACEHOLDER, enterSubmits: true } },
  { id: "comment-text-editor-long", width: 360, direction: "ltr", props: { value: PARAGRAPHS, placeholder: PLACEHOLDER, enterSubmits: false } },
  { id: "comment-text-editor-two-lines", width: 360, direction: "ltr", props: { value: PARAGRAPHS, placeholder: PLACEHOLDER, enterSubmits: true, maxLines: 2 } },
  { id: "comment-text-editor-labelled", width: 360, direction: "ltr", props: { value: "", placeholder: "Коментар до рядка 42 у файлі src/lib/config.ts", enterSubmits: true, "aria-label": "Comment on line 42" } },
  { id: "comment-text-editor-narrow", width: 160, direction: "ltr", props: { value: NOTE, placeholder: PLACEHOLDER, enterSubmits: true } },
  { id: "comment-text-editor-rtl", width: 360, direction: "rtl", props: { value: "هذا الفرع يقرأ الإعدادات القديمة قبل تشغيل الترحيل.", placeholder: PLACEHOLDER, enterSubmits: true } },
];
