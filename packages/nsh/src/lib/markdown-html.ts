import type { Definition, FootnoteDefinition, ListItem, Nodes, Parents, Root, Table } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

type Context = { definitions: Map<string, Definition>; notes: Map<string, FootnoteDefinition>; noteOrder: string[] };

const parser = unified().use(remarkParse).use(remarkGfm, { singleTilde: false });
const SAFE_URL = /^(?:https?:|mailto:|tel:|#|\/|\.)/i;
const SAFE_TAG = /^<\/?(?:br|b|i|em|strong|s|del|ins|mark|sub|sup|kbd|small|p|div|details|summary)\s*\/?>$/i;

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const readContext = (tree: Root): Context => {
  const context: Context = { definitions: new Map(), notes: new Map(), noteOrder: [] };
  const walk = (node: Nodes) => {
    if (node.type === "definition" && !context.definitions.has(node.identifier)) context.definitions.set(node.identifier, node);
    if (node.type === "footnoteDefinition" && !context.notes.has(node.identifier)) context.notes.set(node.identifier, node);
    if ("children" in node) node.children.forEach(walk);
  };
  walk(tree);
  return context;
};

const noteNumber = (identifier: string, context: Context): number => {
  if (!context.noteOrder.includes(identifier)) context.noteOrder.push(identifier);
  return context.noteOrder.indexOf(identifier) + 1;
};

const anchor = (url: string, inner: string) => SAFE_URL.test(url) ? `<a href="${escape(url)}">${inner}</a>` : inner;
const htmlOf = (node: Parents, context: Context): string => node.children.map((child) => toHtml(child, context)).join("");

const itemHtml = (item: ListItem, spread: boolean, context: Context): string => {
  const mark = item.checked === null || item.checked === undefined ? "" : `<input type="checkbox" disabled${item.checked ? " checked" : ""}> `;
  const body = item.children.map((child) => child.type === "paragraph" && !spread ? htmlOf(child, context) : toHtml(child, context)).join("\n");
  return `<li>${mark}${body}</li>`;
};

const tableHtml = (table: Table, context: Context): string => {
  const rows = table.children.map((row, index) => `<tr>${row.children.map((cell, column) => {
    const tag = index === 0 ? "th" : "td";
    const align = table.align?.[column];
    return `<${tag}${align ? ` style="text-align:${align}"` : ""}>${htmlOf(cell, context)}</${tag}>`;
  }).join("")}</tr>`);
  return `<table><thead>${rows[0] ?? ""}</thead><tbody>${rows.slice(1).join("")}</tbody></table>`;
};

function toHtml(node: Nodes, context: Context): string {
  switch (node.type) {
    case "text": return escape(node.value);
    case "paragraph": return `<p>${htmlOf(node, context)}</p>`;
    case "heading": return `<h${node.depth}>${htmlOf(node, context)}</h${node.depth}>`;
    case "strong": return `<strong>${htmlOf(node, context)}</strong>`;
    case "emphasis": return `<em>${htmlOf(node, context)}</em>`;
    case "delete": return `<del>${htmlOf(node, context)}</del>`;
    case "inlineCode": return `<code>${escape(node.value)}</code>`;
    case "code": {
      const language = node.lang ? ` class="language-${escape(node.lang)}"` : "";
      return `<pre><code${language}>${escape(node.value)}\n</code></pre>`;
    }
    case "blockquote": return `<blockquote>${htmlOf(node, context)}</blockquote>`;
    case "list": {
      const tag = node.ordered ? "ol" : "ul";
      const start = node.ordered && node.start && node.start !== 1 ? ` start="${node.start}"` : "";
      const spread = node.spread === true || node.children.some((item) => item.spread);
      return `<${tag}${start}>${node.children.map((item) => itemHtml(item, spread, context)).join("")}</${tag}>`;
    }
    case "table": return tableHtml(node, context);
    case "link": return anchor(node.url, htmlOf(node, context));
    case "linkReference": return anchor(context.definitions.get(node.identifier)?.url ?? "", htmlOf(node, context));
    case "image":
    case "imageReference": return escape(node.alt ?? "");
    case "footnoteReference": return `<sup>${noteNumber(node.identifier, context)}</sup>`;
    case "html": return SAFE_TAG.test(node.value.trim()) ? node.value : escape(node.value);
    case "break": return "<br>";
    case "thematicBreak": return "<hr>";
    case "root": return node.children.map((child) => toHtml(child, context)).filter(Boolean).join("\n");
    default: return "";
  }
}

const notesOf = (context: Context, render: (note: FootnoteDefinition) => string): string[] => {
  const notes: string[] = [];
  for (let index = 0; index < context.noteOrder.length; index += 1) {
    const note = context.notes.get(context.noteOrder[index]);
    notes.push(note ? render(note) : "");
  }
  return notes;
};

export function markdownToHtml(markdown: string): string {
  const tree = parser.parse(markdown);
  const context = readContext(tree);
  const body = toHtml(tree, context);
  const notes = notesOf(context, (note) => `<li>${htmlOf(note, context)}</li>`);
  return notes.length ? `${body}\n<hr>\n<ol>${notes.join("")}</ol>` : body;
}
