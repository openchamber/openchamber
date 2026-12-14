export type InlineCommentInputFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  initialText?: string;
  fileLabel?: string;
  lineRange?: { start: number; end: number; side?: "additions" | "deletions" };
  wholeFile?: boolean;
  floating?: boolean;
  band?: boolean;
  saveLabel?: string;
  saving?: boolean;
  review?: "add" | "suggest" | "pending";
};

const FILE = "packages/ui/src/components/comments/InlineCommentInput.tsx";

export const SUGGESTION_CODE = "const total = items.reduce((sum, item) => sum + item.price, 0);";

export const inlineCommentInputStates: readonly InlineCommentInputFixtureState[] = [
  { id: "inline-comment-input-line", width: 560, direction: "ltr", fileLabel: FILE, lineRange: { start: 42, end: 42 } },
  { id: "inline-comment-input-lines", width: 560, direction: "ltr", fileLabel: FILE, lineRange: { start: 48, end: 40, side: "deletions" }, initialText: "This branch never runs when the list is empty." },
  { id: "inline-comment-input-whole-file", width: 560, direction: "ltr", fileLabel: FILE, wholeFile: true },
  { id: "inline-comment-input-review", width: 560, direction: "ltr", fileLabel: FILE, lineRange: { start: 12, end: 14 }, review: "suggest", initialText: "Use reduce here." },
  { id: "inline-comment-input-review-add", width: 560, direction: "ltr", fileLabel: FILE, lineRange: { start: 12, end: 12 }, review: "add" },
  { id: "inline-comment-input-review-adding", width: 560, direction: "ltr", fileLabel: FILE, lineRange: { start: 20, end: 22 }, review: "pending", initialText: "Hold this for the review." },
  { id: "inline-comment-input-saving", width: 560, direction: "ltr", fileLabel: FILE, lineRange: { start: 7, end: 7 }, initialText: "Saving this one.", saving: true },
  { id: "inline-comment-input-save-label", width: 560, direction: "ltr", fileLabel: FILE, lineRange: { start: 7, end: 7 }, initialText: "Edited text.", saveLabel: "Save" },
  { id: "inline-comment-input-no-band", width: 560, direction: "ltr", band: false },
  { id: "inline-comment-input-floating", width: 560, direction: "ltr", floating: true },
  { id: "inline-comment-input-floating-text", width: 560, direction: "ltr", floating: true, fileLabel: "docs/notes.md", initialText: "A quick note on the selection." },
  {
    id: "inline-comment-input-long",
    width: 560,
    direction: "ltr",
    fileLabel: "packages/ui/src/components/a-component-file-name-long-enough-to-truncate-before-the-range.tsx",
    lineRange: { start: 1200, end: 1288 },
    initialText: "A long comment that wraps onto several lines so the field grows with it. It keeps going past the second line and the third, until the field stops growing at its maximum height and scrolls instead of pushing the buttons down any further.",
  },
  { id: "inline-comment-input-narrow", width: 240, direction: "ltr", fileLabel: FILE, lineRange: { start: 42, end: 44 } },
  { id: "inline-comment-input-rtl", width: 560, direction: "rtl", fileLabel: FILE, lineRange: { start: 42, end: 44 }, initialText: "A comment." },
];
