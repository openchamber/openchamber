import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

import type { InlineCommentCardProps } from "./inline-comment-card";

export type InlineCommentCardState = {
  id: string;
  width: number;
  direction?: "rtl";
  props: Omit<InlineCommentCardProps, "onEdit" | "onDelete" | "testID">;
};

const exampleDraft: InlineCommentDraft = {
  id: "draft",
  sessionKey: "session",
  source: "diff",
  fileLabel: "format.ts",
  startLine: 12,
  endLine: 15,
  code: "return value;",
  language: "typescript",
  text: "Keep the original value here.",
  createdAt: 0,
};

const fourLines = "Keep this check.\n\nThe caller can pass an empty value.\nPlease add a test for it.";
const longLine = "This comment asks for a second test. Please include an empty file, a file with one line, and a file with several lines so each caller gets the same result.";

function state(
  name: string,
  width: number,
  draft: Partial<InlineCommentDraft> = {},
  props: Omit<InlineCommentCardState["props"], "draft"> = {},
  direction?: "rtl",
): InlineCommentCardState {
  const id = `inline-comment-card-${name}`;
  return { id, width, direction, props: { ...props, draft: { ...exampleDraft, ...draft, id } } };
}

export const inlineCommentCardColumns: ReadonlyArray<readonly InlineCommentCardState[]> = [
  [
    state("long-lines", 360, { text: fourLines, side: "modified" }),
    state("expanded", 360, { text: fourLines }, { defaultExpanded: true }),
    state("base", 360, { text: "Check the first case.\nCheck the next case.\nKeep the last one." }, { maxWidth: 0 }),
    state("empty", 360, { text: "" }),
  ],
  [
    state("long-text", 320, { text: longLine }),
    state("narrow", 156, { fileLabel: "src/formatters/formatDocumentWithCache.ts", startLine: 0, endLine: 0, text: "Keep this." }),
    state("rtl", 320, {
      fileLabel: "format.ts",
      startLine: 0,
      endLine: 0,
      changedCode: "",
      text: "כדאי לשמור כאן את הערך המקורי.\nהפונקציה יכולה לקבל ערך ריק.\nנא להוסיף בדיקה לערך ריק.\nהתוצאה צריכה להישאר זהה בכל הקריאות.",
    }, { forAgent: true }, "rtl"),
    state("capped", 320, { side: "original", text: "Keep this." }, { maxWidth: 180.75, editorContentWidth: 150 }),
    state("editor-width", 320, { text: "Keep this." }, { editorContentWidth: 240 }),
  ],
];

export const inlineCommentCardStates = inlineCommentCardColumns.flat();
