type MarkdownDiffState = {
  id: `markdown-diff-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  preview: "rich" | "plain" | "invalid" | "pending";
  props: { source: string; incomplete: boolean };
};

const patch = [
  "--- a/src/example.ts",
  "+++ b/src/example.ts",
  "@@ -1 +1 @@",
  "-const old = 1;",
  "+const next = 2;",
].join("\n");

const multiFile = `${patch}\n${patch.replaceAll("example.ts", "second.ts").replace("next", "second")}`;
const longLine = "+nouvelle couleur adaptée pour lecteur daltonien";

export const markdownDiffStates = {
  rich: {
    id: "markdown-diff-rich", width: 360, direction: "ltr", preview: "rich",
    props: { source: patch, incomplete: false },
  },
  snippet: {
    id: "markdown-diff-snippet", width: 360, direction: "ltr", preview: "rich",
    props: { source: "-old\n+new", incomplete: false },
  },
  multiFile: {
    id: "markdown-diff-multiple-files", width: 360, direction: "ltr", preview: "rich",
    props: { source: multiFile, incomplete: false },
  },
  loading: {
    id: "markdown-diff-loading", width: 360, direction: "ltr", preview: "pending",
    props: { source: patch, incomplete: false },
  },
  streaming: {
    id: "markdown-diff-streaming", width: 360, direction: "ltr", preview: "plain",
    props: { source: "--- a/example\n+++", incomplete: true },
  },
  invalid: {
    id: "markdown-diff-malformed", width: 360, direction: "ltr", preview: "invalid",
    props: { source: 'not a patch <example value="literal">', incomplete: false },
  },
  oversizedCharacters: {
    id: "markdown-diff-oversized-characters", width: 360, direction: "ltr", preview: "plain",
    props: { source: `+new\n${" ".repeat(256 * 1024)}\n+over budget`, incomplete: false },
  },
  oversizedLines: {
    id: "markdown-diff-oversized-lines", width: 360, direction: "ltr", preview: "plain",
    props: { source: `+next${"\r\n".repeat(2_000)}+over budget`, incomplete: false },
  },
  empty: {
    id: "markdown-diff-empty", width: 360, direction: "ltr", preview: "invalid",
    props: { source: "", incomplete: false },
  },
  narrow: {
    id: "markdown-diff-narrow", width: 180, direction: "ltr", preview: "plain",
    props: { source: longLine, incomplete: true },
  },
  rtl: {
    id: "markdown-diff-rtl", width: 360, direction: "rtl", preview: "rich",
    props: { source: "-const label = 'قديم';\n+const label = 'جديد';", incomplete: false },
  },
} satisfies Record<string, MarkdownDiffState>;
