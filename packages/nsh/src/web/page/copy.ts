import type { PageElement, PageNode, PageRange } from "./dom";
import { KEEPS_KEYS } from "./walk";

const COPY_MARKER = "data-openchamber-copy";
const TEXT_BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, td, th, summary, pre, .pg-code";
const CODE = "pre, .pg-code";
const EMPTY_CELLS = /<(t[dh])[^>]*><\/\1>/g;
const KEPT = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "li", "table", "thead", "tbody", "tr", "blockquote", "summary", "strong", "b", "em", "i", "del", "s", "u", "sub", "sup", "kbd"]);
const DROPPED = new Set(["svg", "img", "button", "input", "textarea", "select", "style", "script", "iframe", "video", "audio", "colgroup"]);

type Edges = { range: PageRange; onlyAreas: boolean; styleOf: (element: PageElement) => { userSelect: string; display: string; whiteSpace: string } };

const isElement = (node: PageNode): node is PageElement => node.nodeType === 1;
const elementOf = (node: PageNode): PageElement | null => isElement(node) ? node : node.parentNode;
const inArea = (element: PageElement): boolean => {
  for (let at: PageElement | null = element; at; at = at.parentNode) if (at.$page?.selectable || at.classList?.contains("nsh-selectable")) return true;
  return false;
};
const around = (range: PageRange, selector: string): PageElement | null => {
  const start = elementOf(range.startContainer)?.closest(selector) ?? null;
  return start && start === elementOf(range.endContainer)?.closest(selector) ? start : null;
};
const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function textIn(node: PageNode, { range }: Edges): string {
  const text = node.data ?? "";
  const end = node === range.endContainer ? range.endOffset : text.length;
  return text.slice(node === range.startContainer ? range.startOffset : 0, end).replace(/\u2060/g, "");
}

function childrenIn(element: PageElement, edges: Edges): string {
  let out = "";
  for (let child = element.firstChild; child; child = child.nextSibling) if (edges.range.intersectsNode(child)) out += nodeHtml(child, edges);
  return out;
}

function orderedHtml(list: PageElement, edges: Edges): string {
  let number = Number(list.getAttribute("start") ?? 1);
  let start: number | null = null;
  let inner = "";
  for (const item of list.children) {
    const html = edges.range.intersectsNode(item) ? nodeHtml(item, edges) : "";
    if (html) start ??= number;
    inner += html;
    number++;
  }
  if (start === null) return "";
  return start === 1 ? `<ol>${inner}</ol>` : `<ol start="${start}">${inner}</ol>`;
}

function itemHtml(item: PageElement, edges: Edges): string {
  const inner = childrenIn(item, edges);
  if (!inner) return "";
  const only = /^<p>((?:(?!<p>)[\s\S])*?)<\/p>((?:(?!<p>)[\s\S])*)$/.exec(inner);
  const box = item.classList.contains("md-task") ? item.querySelector(".md-box") : null;
  const task = box ? `<input type="checkbox" disabled=""${box.getAttribute("aria-checked") === "true" ? ' checked=""' : ""}> ` : "";
  return `<li>${task}${only ? only[1] + only[2] : inner}</li>`;
}

function cellHtml(cell: PageElement, tag: string, inner: string): string {
  const span = Number(cell.getAttribute("colspan") ?? 1);
  const align = cell.getAttribute("data-align");
  return `<${tag}${span > 1 ? ` colspan="${span}"` : ""}${align && align !== "none" ? ` style="text-align: ${align}"` : ""}>${inner}</${tag}>`;
}

function elementHtml(element: PageElement, edges: Edges): string {
  const tag = element.tagName.toLowerCase();
  if (DROPPED.has(tag)) return "";
  const style = edges.styleOf(element);
  if (style.display === "none") return "";
  if (element.classList.contains("katex")) return escapeHtml(element.querySelector("annotation")?.textContent ?? element.textContent ?? "");
  if (tag === "br" || tag === "hr") return `<${tag}>`;
  if (tag === "li") return itemHtml(element, edges);
  if (tag === "ol") return orderedHtml(element, edges);
  const inner = childrenIn(element, edges);
  if (tag === "td" || tag === "th") return cellHtml(element, tag, inner);
  if (!inner || (tag === "tr" && !inner.replace(EMPTY_CELLS, ""))) return "";
  if (element.classList.contains("pg-code")) return `<pre><code>${inner}</code></pre>`;
  if (tag === "a") {
    const href = element.getAttribute("href");
    return href ? `<a href="${escapeHtml(href)}">${inner}</a>` : inner;
  }
  if (tag === "details") return `<details open="">${inner}</details>`;
  if (tag === "pre" || tag === "code") return `<${tag}>${inner}</${tag}>`;
  if (KEPT.has(tag)) return `<${tag}>${inner}</${tag}>`;
  return element.$page?.tag === "text" && !element.closest(TEXT_BLOCKS) && element.parentNode?.$page?.tag !== "text" ? `<p>${inner}</p>` : inner;
}

function nodeHtml(node: PageNode, edges: Edges): string {
  if (isElement(node)) return elementHtml(node, edges);
  if (node.nodeType !== 3 || !node.parentNode) return "";
  const style = edges.styleOf(node.parentNode);
  if (style.userSelect === "none") return "";
  if (edges.onlyAreas && !inArea(node.parentNode)) return "";
  const html = escapeHtml(textIn(node, edges));
  return style.whiteSpace.startsWith("pre") && !node.parentNode.closest(CODE) ? html.replace(/\n/g, "<br>") : html;
}

export function copiedHtml(range: PageRange, root: PageElement, styleOf: Edges["styleOf"]): string | null {
  const start = elementOf(range.startContainer);
  const edges = { range, styleOf, onlyAreas: !!start && inArea(start) };
  const block = around(range, TEXT_BLOCKS);
  if (block?.closest(CODE)) return null;
  const html = childrenIn(block ?? root, edges);
  if (!html || !around(range, ".md")) return html || null;
  const tag = block ? "span" : "div";
  return `<${tag} ${COPY_MARKER}="">${html}</${tag}>`;
}

export function listenForCopy(root: PageElement): void {
  const view = root.ownerDocument.defaultView;
  root.addEventListener("copy", (event) => {
    const selection = view.getSelection();
    if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const start = elementOf(range.startContainer);
    if (!start || !root.contains(start) || start.closest(".nsh-run") || event.target.closest(KEEPS_KEYS)) return;
    const html = copiedHtml(range, root, (element) => view.getComputedStyle(element));
    event.preventDefault();
    event.clipboardData.setData("text/plain", selection.toString());
    if (html) event.clipboardData.setData("text/html", html);
  });
}
