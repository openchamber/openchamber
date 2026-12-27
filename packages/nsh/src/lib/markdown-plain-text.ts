import type { List, Nodes, Parents, Root } from "mdast";
import type {} from "mdast-util-math";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { remarkDisclosures } from "@/components/chat/markdown/remarkDisclosures";
import { remarkMathCompatibility } from "@/components/chat/markdown/remarkMathCompatibility";

const parser = unified().use(remarkParse).use(remarkGfm, { singleTilde: false }).use(remarkMathCompatibility).use(remarkDisclosures);

const BLOCKS: ReadonlySet<Nodes["type"]> = new Set<Nodes["type"]>([
  "blockquote", "code", "heading", "list", "listItem", "math", "ocDisclosure", "ocDisclosureSummary", "paragraph", "table", "thematicBreak",
]);

type Labels = ReadonlyMap<string, number>;

const inlineText = (node: Parents, labels: Labels): string => node.children.map((child) => textOf(child, labels)).join("");

const blockText = (nodes: readonly Nodes[], separator: string, labels: Labels): string => {
  const blocks: string[] = [];
  let inline = "";
  const flush = () => {
    if (inline.trim()) blocks.push(inline.trim());
    inline = "";
  };
  for (const node of nodes) {
    const text = textOf(node, labels);
    if (!BLOCKS.has(node.type)) {
      inline += text;
      continue;
    }
    flush();
    if (text.trim()) blocks.push(text);
  }
  flush();
  return blocks.join(separator);
};

const listText = (list: List, labels: Labels): string => list.children.map((item, index) => {
  const marker = list.ordered ? `${(list.start ?? 1) + index}. ` : "• ";
  const task = item.checked ? "☑ " : item.checked === false ? "☐ " : "";
  const indent = " ".repeat(marker.length);
  return `${marker}${task}${blockText(item.children, "\n", labels)}`.replace(/\n(?=[^\n])/g, `\n${indent}`);
}).join("\n");

function textOf(node: Nodes, labels: Labels): string {
  switch (node.type) {
    case "text":
    case "html":
    case "inlineCode":
    case "code":
    case "inlineMath":
    case "math": return node.value;
    case "break": return "\n\n";
    case "image":
    case "imageReference": return node.alt ?? "";
    case "footnoteReference": return String(labels.get(node.identifier) ?? "");
    case "paragraph":
    case "heading":
    case "ocDisclosureSummary": return inlineText(node, labels).trim();
    case "list": return listText(node, labels);
    case "table": return node.children.map((row) => row.children
      .map((cell) => inlineText(cell, labels).replace(/\s*\n+\s*/g, " ").trim()).join("\t")).join("\n");
    case "blockquote":
    case "listItem":
    case "ocDisclosure":
    case "root": return blockText(node.children, "\n\n", labels);
    case "strong":
    case "emphasis":
    case "delete":
    case "link":
    case "linkReference": return inlineText(node, labels);
    default: return "";
  }
}

const noteLabels = (tree: Root): Labels => {
  const labels = new Map<string, number>();
  const walk = (node: Nodes) => {
    if (node.type === "footnoteReference" && !labels.has(node.identifier)) labels.set(node.identifier, labels.size + 1);
    if ("children" in node) node.children.forEach(walk);
  };
  walk(tree);
  return labels;
};

export function markdownToPlainText(markdown: string): string {
  const tree = parser.parse(markdown);
  parser.runSync(tree, markdown);
  return blockText(tree.children, "\n\n", noteLabels(tree));
}
