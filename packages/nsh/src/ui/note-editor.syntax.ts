import { NodeType, Parser, Tree, TreeFragment } from "@lezer/common";
import type { Input, PartialParse } from "@lezer/common";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { Emoji, GFM, parseCode, parser, Subscript, Superscript } from "@lezer/markdown";

import type { NoteMarkdownSyntax } from "./note-editor.marks";

const htmlType = NodeType.define({ id: 0, name: "HTML", top: true });

class UnstyledHtmlParser extends Parser {
  createParse(_input: Input, _fragments: readonly TreeFragment[], ranges: readonly { from: number; to: number }[]): PartialParse {
    const to = ranges[ranges.length - 1].to;
    return {
      parsedPos: to,
      stoppedAt: null,
      stopAt: () => undefined,
      advance: () => new Tree(htmlType, [], [], to - ranges[0].from),
    };
  }
}

const noteParser = parser.configure([GFM, Subscript, Superscript, Emoji, parseCode({ htmlParser: new UnstyledHtmlParser() })]);
const highlighter = tagHighlighter([
  { tag: [tags.heading, tags.strong], class: "font-semibold" },
  { tag: tags.emphasis, class: "italic" },
  { tag: tags.strikethrough, class: "line-through" },
  { tag: tags.link, class: "text-primary underline" },
  { tag: [tags.url, tags.processingInstruction, tags.quote], class: "text-muted-foreground" },
]);
const monospace = tagHighlighter([{ tag: tags.monospace, class: "mono" }]);

export function createNoteSyntaxParser(): (value: string) => NoteMarkdownSyntax {
  let previous: { value: string; tree: Tree } | undefined;
  return (value) => {
    const tree = noteParser.parse(value, previous ? reusableFragments(previous.value, previous.tree, value) : undefined);
    previous = { value, tree };
    return noteSyntax(value, tree);
  };
}

export function reusableFragments(before: string, tree: Tree, after: string): readonly TreeFragment[] {
  const limit = Math.min(before.length, after.length);
  let start = 0;
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  let end = 0;
  while (end < limit - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end += 1;
  return TreeFragment.applyChanges(TreeFragment.addTree(tree), [
    { fromA: start, toA: before.length - end, fromB: start, toB: after.length - end },
  ]);
}

function noteSyntax(value: string, tree: Tree): NoteMarkdownSyntax {
  const nodes: NoteMarkdownSyntax["nodes"][number][] = [];
  const highlights: NoteMarkdownSyntax["highlights"][number][] = [];
  tree.iterate({
    enter: ({ name, from, to, node }) => {
      nodes.push({ name, from, to, parent: node.parent?.name });
    },
  });
  highlightTree(tree, [highlighter, monospace], (from, to, classes) => {
    const styles = classes.split(" ");
    highlights.push({ from, to, class: styles.filter((style) => style !== "mono").join(" "), monospace: styles.includes("mono") });
  });
  return { value, nodes, highlights };
}
