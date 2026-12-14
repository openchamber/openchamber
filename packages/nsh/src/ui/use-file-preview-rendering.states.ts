export type UseFilePreviewRenderingState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  file: { name: string; path: string };
  content: string;
  wrapLines: boolean;
  fileLoading?: boolean;
  fileError?: string;
  loadedFilePath?: string;
  hasCanvas?: boolean;
  canMountCanvas?: boolean;
  canvasViewMode?: "preview" | "edit";
  isMarkdown?: boolean;
  mdViewMode?: "preview" | "edit";
  isJson?: boolean;
  jsonViewMode?: "tree" | "text";
  textViewMode?: "view" | "edit";
  variant?: "light" | "dark";
  lineSelection?: { start: number; end: number };
};

const TS_FILE = { name: "greet.ts", path: "/workspace/openchamber/src/greet.ts" };
const MD_FILE = { name: "README.md", path: "/workspace/openchamber/README.md" };
const JSON_FILE = { name: "package.json", path: "/workspace/openchamber/package.json" };
const HTML_FILE = { name: "index.html", path: "/workspace/openchamber/index.html" };

const TS_CONTENT = [
  "export function greet(name: string): string {",
  "  const message = `Hello, ${name}. This line runs long enough to wrap inside a narrow file preview when wrapping is on`;",
  "  return message;",
  "}",
].join("\n");

const LARGE_CONTENT = Array.from({ length: 1700 }, (_, index) => `export const line${index} = "${"x".repeat(100)}";`).join("\n");

export const useFilePreviewRenderingStates: readonly UseFilePreviewRenderingState[] = [
  { id: "use-file-preview-rendering-wrapped", width: 420, height: 160, direction: "ltr", file: TS_FILE, content: TS_CONTENT, wrapLines: true },
  { id: "use-file-preview-rendering-scrolled", width: 420, height: 160, direction: "ltr", file: TS_FILE, content: TS_CONTENT, wrapLines: false },
  { id: "use-file-preview-rendering-plain", width: 420, height: 120, direction: "ltr", file: { name: "NOTES", path: "/workspace/openchamber/NOTES" }, content: "plain text without an extension\nsecond line", wrapLines: true },
  { id: "use-file-preview-rendering-narrow", width: 200, height: 160, direction: "ltr", file: TS_FILE, content: TS_CONTENT, wrapLines: true },
  { id: "use-file-preview-rendering-rtl", width: 420, height: 160, direction: "rtl", file: TS_FILE, content: TS_CONTENT, wrapLines: true },
  { id: "use-file-preview-rendering-dark", width: 420, height: 160, direction: "ltr", file: TS_FILE, content: TS_CONTENT, wrapLines: true, variant: "dark" },
  { id: "use-file-preview-rendering-large", width: 420, height: 160, direction: "ltr", file: TS_FILE, content: LARGE_CONTENT, wrapLines: false },
  { id: "use-file-preview-rendering-loading", width: 420, height: 120, direction: "ltr", file: HTML_FILE, content: "<h1>Hello</h1>", wrapLines: true, hasCanvas: true, canMountCanvas: true, fileLoading: true },
  { id: "use-file-preview-rendering-error", width: 420, height: 120, direction: "ltr", file: HTML_FILE, content: "<h1>Hello</h1>", wrapLines: true, hasCanvas: true, canMountCanvas: true, fileError: "ENOENT" },
  { id: "use-file-preview-rendering-stale", width: 420, height: 120, direction: "ltr", file: HTML_FILE, content: "<h1>Hello</h1>", wrapLines: true, hasCanvas: true, canMountCanvas: true, loadedFilePath: "/workspace/openchamber/other.html" },
  { id: "use-file-preview-rendering-edit", width: 420, height: 120, direction: "ltr", file: TS_FILE, content: TS_CONTENT, wrapLines: true, textViewMode: "edit" },
  { id: "use-file-preview-rendering-canvas", width: 420, height: 120, direction: "ltr", file: HTML_FILE, content: "<h1>Hello</h1>", wrapLines: true, hasCanvas: true, canMountCanvas: true, canvasViewMode: "preview" },
  { id: "use-file-preview-rendering-canvas-edit", width: 420, height: 120, direction: "ltr", file: HTML_FILE, content: "<h1>Hello</h1>", wrapLines: true, hasCanvas: true, canMountCanvas: true, canvasViewMode: "edit" },
  { id: "use-file-preview-rendering-markdown", width: 420, height: 120, direction: "ltr", file: MD_FILE, content: "# Title\n\nBody text", wrapLines: true, isMarkdown: true, mdViewMode: "preview" },
  { id: "use-file-preview-rendering-markdown-dark", width: 420, height: 120, direction: "ltr", file: MD_FILE, content: "# Title\n\nBody text", wrapLines: true, isMarkdown: true, mdViewMode: "preview", variant: "dark" },
  { id: "use-file-preview-rendering-json-tree", width: 420, height: 120, direction: "ltr", file: JSON_FILE, content: "{\n  \"name\": \"openchamber\"\n}", wrapLines: true, isJson: true, jsonViewMode: "tree" },
  { id: "use-file-preview-rendering-commenting", width: 420, height: 160, direction: "ltr", file: TS_FILE, content: TS_CONTENT, wrapLines: true, lineSelection: { start: 1, end: 2 } },
];

export const previewResultText = (result: { showCanvas: boolean; isLargeFile: boolean; assetsColorScheme: string | null; widgetCount: number }) =>
  `canvas ${result.showCanvas ? "yes" : "no"} · large ${result.isLargeFile ? "yes" : "no"} · assets ${result.assetsColorScheme ?? "none"} · widgets ${result.widgetCount}`;
