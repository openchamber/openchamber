import type { VirtualizedCodeBlockProps } from "./virtualized-code-block";

export type VirtualizedCodeBlockState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: VirtualizedCodeBlockProps;
};

export const virtualizedCodeBlockEnd = "virtualized-code-block-virtual-row-80";

const numbered = (count: number) => Array.from({ length: count }, (_, index) => ({
  text: `item_${index + 1}`,
  lineNumber: index + 1,
}));

const comment = "// Rendered: <a> & <b>";

export const virtualizedCodeBlockStates: readonly VirtualizedCodeBlockState[] = [
  {
    id: "virtualized-code-block-virtual", width: 320, direction: "ltr",
    props: { lines: numbered(81), language: "text", maxHeight: "126px" },
  },
  {
    id: "virtualized-code-block-wide-line", width: 160, direction: "ltr",
    props: {
      language: "text",
      lines: [
        { text: "/workspace/packages/native-shell/src/ui/virtualized-code-block.tsx", lineNumber: 8 },
        { text: "short_line", lineNumber: 9 },
      ],
    },
  },
  {
    id: "virtualized-code-block-base", width: 320, direction: "ltr",
    props: {
      language: "",
      lines: [
        { text: "  sample <value>", lineNumber: 14, type: "context" },
        { text: "missing line number", lineNumber: null, type: "added" },
        { text: "No further matches.", lineNumber: 99, isInfo: true },
        { text: "", lineNumber: 17, type: "removed" },
      ],
      lineStyles: (line) => line.type === "added" ? { minHeight: 24 } : undefined,
    },
  },
  {
    id: "virtualized-code-block-narrow", width: 160, direction: "ltr",
    props: {
      language: "text",
      lines: [{ text: "Aucune autre ligne ne correspond à cette recherche.", isInfo: true }],
    },
  },
  {
    id: "virtualized-code-block-rtl", width: 280, direction: "rtl",
    props: {
      language: "text",
      lines: [
        { text: "عرض نتائج البحث", isInfo: true, lineNumber: 41 },
        { text: "item_total = 24", lineNumber: 42 },
      ],
    },
  },
  {
    id: "virtualized-code-block-unnumbered", width: 320, direction: "ltr",
    props: { language: "text", lines: numbered(2), showLineNumbers: false },
  },
  {
    id: "virtualized-code-block-highlighted", width: 320, direction: "ltr",
    props: {
      language: "typescript",
      lines: [{ text: comment, lineNumber: 1 }],
      highlighted: ['<span style="color:var(--md-syntax-comment)">// Rendered: &lt;a&gt; &amp; &lt;b&gt;</span>'],
    },
  },
  {
    id: "virtualized-code-block-empty", width: 320, direction: "ltr",
    props: { language: "text", lines: [] },
  },
  {
    id: "virtualized-code-block-before-threshold", width: 320, direction: "ltr",
    props: { lines: numbered(79), language: "text", maxHeight: "54px", showLineNumbers: false },
  },
  {
    id: "virtualized-code-block-at-threshold", width: 320, direction: "ltr",
    props: { lines: numbered(80), language: "text", maxHeight: "54px", showLineNumbers: false },
  },
];
