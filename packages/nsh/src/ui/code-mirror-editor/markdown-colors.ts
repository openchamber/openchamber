import type { Tree } from "@lezer/common";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { parser } from "@lezer/markdown";
import type { EditorDecoration } from "nsh/base";

import { reusableFragments } from "../note-editor.syntax";
import { lineStarts } from "./search-matches";
export type MarkdownLook = "file" | "source";

const MAX_COLORED_CHARS = 100_000;
const FRONTMATTER = /^---\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)/;

const highlighter = tagHighlighter([
  { tag: tags.url, class: "url" },
  { tag: [tags.link, tags.string, tags.escape], class: "string" },
  { tag: tags.monospace, class: "code" },
  { tag: [tags.heading, tags.labelName], class: "keyword" },
  { tag: [tags.processingInstruction, tags.comment], class: "mark" },
  { tag: tags.list, class: "list" },
  { tag: tags.quote, class: "quote" },
]);

const COLORS = {
  url: "text-syntax-variable",
  string: "text-syntax-string",
  code: "text-syntax-string",
  keyword: "text-syntax-keyword",
  mark: "text-syntax-comment",
  list: "text-[color:color-mix(in_srgb,var(--muted-foreground)_40%,var(--foreground)_60%)]",
  quote: "text-markdown-blockquote",
} as const;
type Kind = keyof typeof COLORS;

const SOURCE_ORDER: readonly Kind[] = ["url", "string", "code", "keyword", "mark", "list", "quote"];
const FILE_ORDER: readonly Kind[] = ["list", "quote"];

function inNamedFence(tree: Tree, offset: number) {
  const node = tree.resolveInner(offset, 1);
  return node.name === "CodeText" && Boolean(node.parent?.getChild("CodeInfo"));
}

function markdownColors(value: string, tree: Tree, look: MarkdownLook): EditorDecoration[] {
  const order = look === "file" ? FILE_ORDER : SOURCE_ORDER;
  const runs: { from: number; to: number; color: string; italic: boolean }[] = [];
  const start = FRONTMATTER.exec(value)?.[0].length ?? 0;
  highlightTree(tree, highlighter, (from, to, classes) => {
    const kinds = classes.split(" ");
    const kind = order.find((name) => kinds.includes(name));
    if (!kind || (kinds.includes("code") && inNamedFence(tree, from))) return;
    const color = COLORS[kind];
    const italic = kinds.includes("quote");
    const last = runs.at(-1);
    if (last && last.to === from && last.color === color && last.italic === italic) last.to = to;
    else runs.push({ from, to, color, italic });
  }, start);

  const starts = lineStarts(value);
  let line = 0;
  const position = (offset: number) => {
    while (line + 1 < starts.length && starts[line + 1] <= offset) line += 1;
    return { line, column: offset - starts[line] };
  };
  return runs.map(({ from, to, color, italic }) => ({
    range: { start: position(from), end: position(to) },
    class: italic ? `${color} italic` : color,
  }));
}

export function createMarkdownColors(): (value: string, look: MarkdownLook) => EditorDecoration[] | undefined {
  let previous: { value: string; tree: Tree } | undefined;
  return (value, look) => {
    if (value.length > MAX_COLORED_CHARS) {
      previous = undefined;
      return undefined;
    }
    const tree = parser.parse(value, previous ? reusableFragments(previous.value, previous.tree, value) : undefined);
    previous = { value, tree };
    return markdownColors(value, tree, look);
  };
}
