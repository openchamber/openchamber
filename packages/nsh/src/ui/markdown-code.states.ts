export type MarkdownCodeStateToken = { content: string; color?: string };

export type MarkdownCodeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  language: string;
  source: string;
  purpose?: "copy" | "image";
  suggestion?: boolean;
  highlightedLines?: MarkdownCodeStateToken[][];
  clipboard?: "failed" | "deferred";
  incomplete?: boolean;
};

const TS_SOURCE = [
  "export function greet(name: string) {",
  "  return `Hello, ${name}`;",
  "",
  "}",
].join("\n");

const LONG_SOURCE = "const message = \"A single line of code that runs long enough to wrap across the code block's width when wrapping is on\";";

const DIFF_SOURCE = [
  "--- a/src/greet.ts",
  "+++ b/src/greet.ts",
  "@@ -1,3 +1,3 @@",
  " export function greet(name: string) {",
  "-  return 'Hello ' + name;",
  "+  return `Hello, ${name}`;",
  " }",
].join("\n");

const KEYWORD = "#d73a49";
const FUNCTION = "#6f42c1";
const STRING = "#032f62";

const HIGHLIGHTED_SOURCE = "const answer = compute(\"forty two\");";

export const markdownCodeStates: readonly MarkdownCodeState[] = [
  { id: "markdown-code-base", width: 420, direction: "ltr", language: "ts", source: TS_SOURCE },
  { id: "markdown-code-plain", width: 420, direction: "ltr", language: "", source: "npm install\nnpm run build" },
  { id: "markdown-code-long", width: 420, direction: "ltr", language: "js", source: LONG_SOURCE },
  { id: "markdown-code-incomplete", width: 420, direction: "ltr", language: "ts", source: "const pending =", incomplete: true },
  {
    id: "markdown-code-highlighted",
    width: 420,
    direction: "ltr",
    language: "js",
    source: HIGHLIGHTED_SOURCE,
    highlightedLines: [[
      { content: "const", color: KEYWORD },
      { content: " answer " },
      { content: "=", color: KEYWORD },
      { content: " " },
      { content: "compute", color: FUNCTION },
      { content: "(" },
      { content: "\"forty two\"", color: STRING },
      { content: ");" },
    ]],
  },
  { id: "markdown-code-diff", width: 420, direction: "ltr", language: "diff", source: DIFF_SOURCE },
  { id: "markdown-code-suggestion", width: 420, direction: "ltr", language: "suggestion", source: "  return `Hello, ${name}`;", suggestion: true },
  { id: "markdown-code-copy-export", width: 420, direction: "ltr", language: "ts", source: TS_SOURCE, purpose: "copy" },
  { id: "markdown-code-image-export", width: 420, direction: "ltr", language: "ts", source: TS_SOURCE, purpose: "image" },
  { id: "markdown-code-copy-failed", width: 420, direction: "ltr", language: "ts", source: "const clipboardDenied = true;", clipboard: "failed" },
  { id: "markdown-code-copy-deferred", width: 420, direction: "ltr", language: "ts", source: "const copiedAfterClose = true;", clipboard: "deferred" },
  { id: "markdown-code-narrow", width: 200, direction: "ltr", language: "ts", source: TS_SOURCE },
  { id: "markdown-code-rtl", width: 320, direction: "rtl", language: "ts", source: 'const title = "Зміни для вузької панелі";' },
];
