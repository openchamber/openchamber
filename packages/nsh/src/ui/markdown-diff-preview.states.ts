import type { MarkdownDiffPreviewProps } from "./markdown-diff-preview";
import { TOOL_DIFF_PREVIEW_MAX_CHARS } from "../lib/tool-diff-preview-limit";

export type MarkdownDiffPreviewState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: MarkdownDiffPreviewProps;
};

const namedPatch = (path: string, body: string) => `--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n${body}`;
const richEntry = (title: string, patch: string, index = 0) => ({
  id: `fallback-${index}`, title, patch, renderMode: "diff" as const,
});

const first = richEntry("src/example.ts", namedPatch("src/example.ts", "-const old = 1;\n+const next = 2;"));
const second = richEntry("src/second.ts", namedPatch("src/second.ts", "-return false;\n+return true;"), 1);
const snippet = richEntry("Diff", "--- Diff\n+++ Diff\n@@ -1 +1 @@\n-old\n+new");
const longPath = "src/veryLongConfigurationFileNameUsedForMarkdownDiffPreview.ts";
const narrow = richEntry(longPath, namedPatch(longPath, "-old\n+new"));
const rtl = richEntry("src/الإعدادات.ts", namedPatch("src/الإعدادات.ts", "-قديم\n+جديد"));
const malformed = "not a patch <script>alert(1)</script>";
const invalidFile = "--- a/src/broken.ts\n+++ b/src/broken.ts\n@@\n-old\n+new";
const oversized = `${first.patch}\n${" ".repeat(TOOL_DIFF_PREVIEW_MAX_CHARS)}`;

export const markdownDiffPreviewStates: readonly MarkdownDiffPreviewState[] = [
  { id: "markdown-diff-preview-file", width: 320, direction: "ltr", props: { source: first.patch, entries: [first] } },
  { id: "markdown-diff-preview-snippet", width: 320, direction: "ltr", props: { source: "-old\n+new", entries: [snippet] } },
  { id: "markdown-diff-preview-multiple", width: 320, direction: "ltr", props: { source: `${first.patch}\n${second.patch}`, entries: [first, second] } },
  { id: "markdown-diff-preview-empty", width: 320, direction: "ltr", props: { source: "", entries: [] } },
  { id: "markdown-diff-preview-malformed", width: 320, direction: "ltr", props: { source: malformed } },
  {
    id: "markdown-diff-preview-mixed",
    width: 320,
    direction: "ltr",
    props: {
      source: `${first.patch}\n${invalidFile}`,
      entries: [first, { id: "fallback-1", title: "Diff", patch: invalidFile, renderMode: "text" }],
    },
  },
  {
    id: "markdown-diff-preview-oversized",
    width: 320,
    direction: "ltr",
    props: {
      source: oversized,
      entries: [{ id: "fallback-0", title: "Diff", patch: oversized, renderMode: "text" }],
    },
  },
  { id: "markdown-diff-preview-narrow", width: 170, direction: "ltr", props: { source: narrow.patch, entries: [narrow] } },
  { id: "markdown-diff-preview-rtl", width: 320, direction: "rtl", props: { source: rtl.patch, entries: [rtl] } },
];

export const markdownDiffPreviewColumns = [
  markdownDiffPreviewStates.slice(0, 4),
  markdownDiffPreviewStates.slice(4, 7),
  markdownDiffPreviewStates.slice(7),
];
