import type { HighlightedLinesResult } from "@/components/code/useHighlightedLines";

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  highlighted?: HighlightedLinesResult;
  nativeOnly?: boolean;
};

export type DiffPreviewState = Frame & { props: { diff: string; filePath?: string } };
export type WritePreviewState = Frame & { props: { content: string; filePath?: string } };

function highlightedLine(content: string, token = "foreground") {
  const escaped = content.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return content ? `<span style="color:var(--md-syntax-${token})">${escaped}</span>` : "";
}

function ready(...lines: string[]): HighlightedLinesResult {
  return { status: "ready", lines: lines.map((line) => highlightedLine(line)) };
}

const loading = { status: "loading", lines: null, carriedLines: [] } satisfies HighlightedLinesResult;
const failed = { status: "failed", lines: null } satisfies HighlightedLinesResult;

const multiHunkDiff = [
  "Index: /project/config.txt",
  "===================================================================",
  "--- /project/config.txt",
  "+++ /project/config.txt",
  "@@ -7,2 +11,2 @@",
  "  Mode",
  "-Quiet",
  "+Verbose",
  "@@ -18,1 +22,1 @@",
  "-Off",
  "+On",
].join("\n");

export const diffPreviewStates: readonly DiffPreviewState[] = [
  {
    id: "chat-diff-preview-base",
    width: 320,
    direction: "ltr",
    props: { diff: multiHunkDiff, filePath: "/requested/ignored.txt" },
    highlighted: ready(" Mode", "Quiet", "Verbose", "Off", "On"),
  },
  {
    id: "chat-diff-preview-path-fallback",
    width: 320,
    direction: "ltr",
    props: { diff: "@@ -5 +5 @@\n-Before\n+After\n Kept", filePath: "/project/notes.txt" },
    highlighted: ready("Before", "After", "Kept"),
  },
  {
    id: "chat-diff-preview-file-fallback",
    width: 320,
    direction: "ltr",
    props: { diff: "@@ -3,0 +3,0 @@" },
    highlighted: ready(),
  },
  {
    id: "chat-diff-preview-empty",
    width: 320,
    direction: "ltr",
    props: { diff: "", filePath: "/project/empty.txt" },
    highlighted: ready(),
  },
  {
    id: "chat-diff-preview-loading",
    width: 192,
    direction: "ltr",
    props: { diff: "Index: /project/pending.txt\n@@ -8,0 +8,1 @@\n+Still waiting on highlighting" },
    highlighted: loading,
  },
  {
    id: "chat-diff-preview-rtl",
    width: 320,
    direction: "rtl",
    props: { diff: "Index: /project/الإعدادات.txt\n@@ -2,1 +2,1 @@\n-صغير\n+كبير" },
    highlighted: ready("صغير", "كبير"),
  },
];

export const writePreviewStates: readonly WritePreviewState[] = [
  {
    id: "chat-diff-preview-write-highlighted",
    width: 320,
    direction: "ltr",
    props: { content: "// <draft> & review", filePath: "/project/draft.js" },
    highlighted: { status: "ready", lines: [highlightedLine("// <draft> & review", "comment")] },
  },
  {
    id: "chat-diff-preview-write-empty",
    width: 320,
    direction: "ltr",
    props: { content: "" },
    highlighted: ready(""),
  },
  {
    id: "chat-diff-preview-write-narrow",
    width: 192,
    direction: "ltr",
    props: { content: "  publish the new settings file\n\nDone\n", filePath: "/project/configuration notes.txt" },
    highlighted: ready("  publish the new settings file", "", "Done", ""),
  },
  {
    id: "chat-diff-preview-write-rtl",
    width: 320,
    direction: "rtl",
    props: { content: "مسودة ملاحظات المشروع", filePath: "/project/ملاحظات.txt" },
    highlighted: ready("مسودة ملاحظات المشروع"),
  },
  {
    id: "chat-diff-preview-write-loading",
    width: 320,
    direction: "ltr",
    props: { content: "Pending write", filePath: "/project/pending-write.txt" },
    highlighted: loading,
  },
  {
    id: "chat-diff-preview-write-failed",
    width: 320,
    direction: "ltr",
    props: { content: "Text remains available when highlighting fails", filePath: "/project/fallback.txt" },
    highlighted: failed,
  },
  {
    id: "chat-diff-preview-write-carried",
    width: 320,
    direction: "ltr",
    props: { content: "// carried <draft>\nnew line waiting", filePath: "/project/carried.js" },
    highlighted: { status: "loading", lines: null, carriedLines: [highlightedLine("// carried <draft>", "comment"), undefined] },
    nativeOnly: true,
  },
];
