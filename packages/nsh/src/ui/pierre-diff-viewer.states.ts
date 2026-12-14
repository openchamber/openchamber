export type PierreDiffViewerState = {
  id: string;
  width: number;
  height?: number;
  direction: "ltr" | "rtl";
  original: string;
  modified: string;
  renderSideBySide: boolean;
  wrapLines?: boolean;
  layout?: "fill" | "inline";
  hideWhitespace?: boolean;
  hunkActions?: boolean;
};

export const HUNK_ACTION_ANCHORS = [
  { index: 0, side: "additions" as const, lineNumber: 1, span: { deletions: [1, 5] as const, additions: [1, 4] as const } },
];

const SMALL_BEFORE = [
  "export function greet(name: string) {",
  "  const message = `Hello, ${name}`;",
  "  console.log(message);",
  "  return message;",
  "}",
  "",
].join("\n");

const SMALL_AFTER = [
  "export function greet(name: string, punctuation = \"!\") {",
  "  const message = `Hello, ${name}${punctuation}`;",
  "  return message;",
  "}",
  "",
  "export const shout = (name: string) => greet(name).toUpperCase();",
  "",
].join("\n");

const LONG_LINE_BEFORE = "const settings = { theme: \"dark\", fontSize: 13, lineHeight: 24, wrapLines: false, showWhitespace: false };\n";
const LONG_LINE_AFTER = "const settings = { theme: \"light\", fontSize: 14, lineHeight: 24, wrapLines: true, showWhitespace: false, tabSize: 2 };\n";

const numbered = (count: number, changeAt: number, changed: string) =>
  Array.from({ length: count }, (_, index) => (index === changeAt ? changed : `line ${index + 1} of the generated file`)).join("\n") + "\n";

const GAP_BEFORE = numbered(40, 19, "line 20 of the generated file");
const GAP_AFTER = numbered(40, 19, "line 20 was rewritten by the change");

const WHITESPACE_BEFORE = "if (ready) {\n  start();\n}\n";
const WHITESPACE_AFTER = "if (ready) {\n    start();\n}\n";

const MIXED_BEFORE = "if (ready) {\n  start();\n}\nfinish();\n";
const MIXED_AFTER = "if (ready) {\n    start();\n}\nfinish(\"готово\");\n";

export const pierreDiffViewerStates: readonly PierreDiffViewerState[] = [
  { id: "pierre-diff-viewer-unified", width: 560, height: 260, direction: "ltr", original: SMALL_BEFORE, modified: SMALL_AFTER, renderSideBySide: false },
  { id: "pierre-diff-viewer-split", width: 720, height: 220, direction: "ltr", original: SMALL_BEFORE, modified: SMALL_AFTER, renderSideBySide: true },
  { id: "pierre-diff-viewer-wrap", width: 420, height: 200, direction: "ltr", original: LONG_LINE_BEFORE, modified: LONG_LINE_AFTER, renderSideBySide: false, wrapLines: true },
  { id: "pierre-diff-viewer-nowrap", width: 420, height: 120, direction: "ltr", original: LONG_LINE_BEFORE, modified: LONG_LINE_AFTER, renderSideBySide: false },
  { id: "pierre-diff-viewer-gaps", width: 560, height: 300, direction: "ltr", original: GAP_BEFORE, modified: GAP_AFTER, renderSideBySide: false },
  { id: "pierre-diff-viewer-inline", width: 560, direction: "ltr", original: SMALL_BEFORE, modified: SMALL_AFTER, renderSideBySide: false, layout: "inline" },
  { id: "pierre-diff-viewer-whitespace", width: 560, direction: "ltr", original: WHITESPACE_BEFORE, modified: WHITESPACE_AFTER, renderSideBySide: false, hideWhitespace: true, layout: "inline" },
  { id: "pierre-diff-viewer-whitespace-mixed", width: 560, direction: "ltr", original: MIXED_BEFORE, modified: MIXED_AFTER, renderSideBySide: false, hideWhitespace: true, layout: "inline" },
  { id: "pierre-diff-viewer-identical", width: 560, direction: "ltr", original: SMALL_BEFORE, modified: SMALL_BEFORE, renderSideBySide: false, layout: "inline" },
  { id: "pierre-diff-viewer-hunk-actions", width: 560, height: 260, direction: "ltr", original: SMALL_BEFORE, modified: SMALL_AFTER, renderSideBySide: false, hunkActions: true },
  { id: "pierre-diff-viewer-narrow", width: 240, height: 220, direction: "ltr", original: SMALL_BEFORE, modified: SMALL_AFTER, renderSideBySide: false },
  { id: "pierre-diff-viewer-rtl", width: 560, height: 220, direction: "rtl", original: SMALL_BEFORE, modified: SMALL_AFTER, renderSideBySide: false },
];
