import type { CodeSelectionQuote } from "./use-code-selection-comment";

export const selectionDocument = "function greet(name) {\n\tconst a = 1;   \n  const b = 1;\n}";
const editedDocument = `export ${selectionDocument}`;
const secondLine = selectionDocument.indexOf("\n") + 1;
const thirdLine = selectionDocument.indexOf("\n", secondLine) + 1;

type Range = readonly [anchor: number, head: number];
type SelectionCase = {
  id: string;
  ranges: readonly Range[];
  quote?: CodeSelectionQuote;
  document?: string;
  filePath?: string | null;
  unfocused?: boolean;
  scrolled?: boolean;
  unanchored?: boolean;
  open?: boolean;
  text?: string;
  refuseSave?: boolean;
  direction?: "rtl";
  width?: number;
};

const word = { from: 9, to: 14, code: "greet", startLine: 1, endLine: 1 };
const single = { ranges: [[9, 14]], quote: word } satisfies Omit<SelectionCase, "id">;

export const codeSelectionCases: readonly SelectionCase[] = [
  { id: "empty", ranges: [[9, 9]] },
  { id: "multiple", ranges: [[9, 14], [secondLine, secondLine + 6]] },
  { id: "unfocused", ranges: single.ranges, unfocused: true },
  { id: "no-file", ranges: single.ranges, filePath: null },
  {
    id: "selected", ranges: [[16, secondLine + 14]], document: editedDocument,
    quote: { from: 16, to: secondLine + 14, code: "greet(name) {\n\tconst ", startLine: 1, endLine: 2 },
  },
  { id: "open", ...single, open: true },
  { id: "refused", ...single, open: true, refuseSave: true, text: "keep me" },
  {
    id: "all", ranges: [[0, selectionDocument.length]], scrolled: true,
    quote: { from: 0, to: selectionDocument.length, code: selectionDocument, startLine: 1, endLine: 4 },
  },
  {
    id: "backward", ranges: [[thirdLine + 7, 15]],
    quote: { from: 15, to: thirdLine + 7, code: "name) {\n\tconst a = 1;   \n  const", startLine: 1, endLine: 3 },
  },
  {
    id: "spaces", ranges: [[secondLine, thirdLine - 1]],
    quote: { from: secondLine, to: thirdLine - 1, code: "\tconst a = 1;   ", startLine: 2, endLine: 2 },
  },
  {
    id: "line-start", ranges: [[secondLine, thirdLine]],
    quote: { from: secondLine, to: thirdLine, code: "\tconst a = 1;   \n", startLine: 2, endLine: 2 },
  },
  {
    id: "repeated", ranges: [[thirdLine + 10, thirdLine + 14]],
    quote: { from: thirdLine + 10, to: thirdLine + 14, code: "= 1;", startLine: 3, endLine: 3 },
  },
  {
    id: "narrow", width: 220, ranges: [[thirdLine, selectionDocument.length]], open: true,
    quote: { from: thirdLine, to: selectionDocument.length, code: "  const b = 1;\n}", startLine: 3, endLine: 4 },
  },
  {
    id: "rtl", ...single, direction: "rtl", open: true,
    filePath: "src/مثال-طويل-لتعليق-على-الجزء-المحدد-من-الشيفرة.ts",
    text: "هل يمكننا استخدام قيمة واحدة هنا؟ هذه ملاحظة طويلة لاختبار اتجاه الكتابة وعرض حقل التعليق.",
  },
  { id: "unanchored", ...single, unanchored: true },
];

export const selectionFixtureSize = { width: 1080, height: 784 };
export const selectionDraftTarget = { directory: "/repo", sessionKey: "ses_1" };
export const selectionTestID = (id: string) => `use-code-selection-comment-${id}`;
export const selectionFilePath = (state: SelectionCase) =>
  state.filePath === undefined ? "src/a.ts" : state.filePath;

export function selectionFrame(state: SelectionCase, index: number) {
  const left = index % 2 === 0 ? 16 : 544;
  const top = 14 + Math.floor(index / 2) * 96;
  const width = state.width ?? 520;
  return { left, top, width, height: 94 };
}

export function selectionAnchor(state: SelectionCase, index: number) {
  const { left, top, width } = selectionFrame(state, index);
  return { x: left + (state.width ? 60 : width / 2), y: top + 72 };
}

export const selectionActions = [
  { id: "scope", label: "dialog.common.actions.close" },
  { id: "file", label: "filesView.tree.actions.refreshTitle" },
  { id: "move", label: "filesView.tree.actions.refreshTitle" },
  { id: "refresh", label: "mobile.files.refreshAria" },
  { id: "remove", label: "chat.chatInput.reviewCommentsRemove" },
  { id: "outside", label: "dialog.common.actions.cancel" },
] as const;
