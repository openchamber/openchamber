import { expect, test } from "bun:test";

import { copiedHtml } from "../../src/web/page/copy";

const matches = (node, selector) => selector.split(",").map((one) => one.trim())
  .some((one) => one.startsWith(".") ? node.classList.contains(one.slice(1)) : one === node.tagName.toLowerCase());

class Text {
  nodeType = 3;
  parentNode = null;
  nextSibling = null;
  firstChild = null;
  constructor(data) { this.data = data; }
}
class Element {
  nodeType = 1;
  parentNode = null;
  nextSibling = null;
  constructor(tag, look, children) {
    const classes = look.class?.split(" ") ?? [];
    Object.assign(this, { tagName: tag.toUpperCase(), childNodes: children, attrs: look.attrs ?? {}, $page: look.page, off: look.off, classList: { contains: (name) => classes.includes(name) } });
    children.forEach((node, index) => Object.assign(node, { parentNode: this, nextSibling: children[index + 1] ?? null }));
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get children() { return this.childNodes.filter((node) => node.nodeType === 1); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  closest(selector) { return matches(this, selector) ? this : this.parentNode?.closest(selector) ?? null; }
  querySelector(selector) {
    for (const child of this.children) {
      const found = matches(child, selector) ? child : child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
}
const el = (tag, look, ...children) => new Element(tag, look, children.map((child) => child instanceof Element ? child : new Text(child)));

function copied(root, from, to, taken = to.length) {
  const order = [];
  const walk = (node) => {
    order.push(node);
    for (let child = node.firstChild; child; child = child.nextSibling) walk(child);
  };
  walk(root);
  const start = order.find((node) => node.data?.includes(from));
  const end = order.find((node) => node.data?.includes(to));
  const inside = order.slice(order.indexOf(start), order.indexOf(end) + 1);
  const has = (node) => inside.includes(node) || Boolean(node.childNodes?.some(has));
  const range = { startContainer: start, startOffset: start.data.indexOf(from), endContainer: end, endOffset: end.data.indexOf(to) + taken, intersectsNode: has };
  return copiedHtml(range, root, (element) => ({ userSelect: element.off ? "none" : "text", display: "block", whiteSpace: "pre-wrap" }));
}

const reply = () => el("div", { class: "md md-on", page: { tag: "view", selectable: true } },
  el("p", { class: "x" }, "Go to ", el("a", { class: "md-a", attrs: { href: "https://a.test/?x=1&y=2" } }, "a <page>"), el("strong", {}, " now")),
  el("ol", { attrs: { start: "2" } }, el("li", {}, el("p", {}, "two")), el("li", {}, el("p", {}, "three"), el("ul", {}, el("li", { class: "md-task" }, el("span", { class: "md-box", attrs: { "aria-checked": "true" }, off: true }, el("svg", {})), "deep")))),
  el("div", { class: "md-code" }, el("div", { off: true }, "ts", el("button", {}, "Copy")), el("pre", {}, el("code", { class: "hl" }, "a < b"))),
  el("table", {}, el("tbody", {}, el("tr", {}, el("td", { attrs: { "data-align": "right" } }, "pears")))));
const page = () => el("div", { off: true },
  reply(),
  el("div", { page: { tag: "text" } }, "build · 3s"),
  el("div", { class: "nsh-selectable", page: { tag: "text" } }, "Asked again"));

test("a copy across messages keeps links, lists, code and tables, and leaves out the app's own controls and labels", () => {
  expect(copied(page(), "Go", "again")).toBe('<p>Go to <a href="https://a.test/?x=1&amp;y=2">a &lt;page&gt;</a><strong> now</strong></p>'
    + '<ol start="2"><li>two</li><li>three<ul><li><input type="checkbox" disabled="" checked=""> deep</li></ul></li></ol>'
    + '<pre><code>a &lt; b</code></pre><table><tbody><tr><td style="text-align: right">pears</td></tr></tbody></table><p>Asked again</p>');
});

test("a copy inside one reply is marked for the composer, and a later first item keeps its number", () => {
  expect(copied(page(), "three", "pears")).toStartWith('<div data-openchamber-copy=""><ol start="3"><li>three<ul>');
  expect(copied(page(), "to ", "a <pa")).toBe('<span data-openchamber-copy="">to <a href="https://a.test/?x=1&amp;y=2">a &lt;pa</a></span>');
});

test("a copy of code alone has no HTML", () => {
  expect(copied(page(), "a < b", "< b")).toBeNull();
});

test("lines of a message stay lines, and tool output and diffs are code", () => {
  const line = (number, text) => el("div", {}, el("div", { off: true }, number), el("div", {}, `${text}\n`));
  const chat = el("div", {},
    el("div", { page: { tag: "text" } }, "first\nsecond"),
    el("div", { class: "pg-code ch-out", page: { tag: "text" } }, "one\n  two"),
    el("div", { class: "pg-code ch-diff", page: { tag: "view" } }, line("1", "old();"), line("2", "  new();")),
    el("div", { page: { tag: "text" } }, "last"));
  expect(copied(chat, "first", "last")).toBe("<p>first<br>second</p><pre><code>one\n  two</code></pre><pre><code>old();\n  new();\n</code></pre><p>last</p>");
  expect(copied(chat, "old", "new();")).toBeNull();
});

test("empty and spanning cells keep the columns, and a table only touched is left out", () => {
  const cells = el("table", {}, el("tbody", {},
    el("tr", {}, el("td", {}, "pears"), el("td", {}), el("td", {}, "3")),
    el("tr", {}, el("td", { attrs: { colspan: "2" } }, "Total"), el("td", {}, "4"))));
  const text = (words) => el("div", { page: { tag: "text" } }, words);
  expect(copied(el("div", {}, text("before"), cells), "before", "4"))
    .toBe('<p>before</p><table><tbody><tr><td>pears</td><td></td><td>3</td></tr><tr><td colspan="2">Total</td><td>4</td></tr></tbody></table>');
  expect(copied(el("div", {}, text("before"), cells), "before", "pears", 0)).toBe("<p>before</p>");
});

test("deeply nested numbered lists are read once", () => {
  let list = el("ol", {}, el("li", {}, "deep"));
  for (let depth = 0; depth < 31; depth++) list = el("ol", {}, el("li", {}, list));
  let read = 0;
  const range = { startContainer: list, startOffset: 0, endContainer: list, endOffset: 1, intersectsNode: () => true };
  expect(copiedHtml(range, el("div", {}, list), () => { read++; return { userSelect: "text", display: "block", whiteSpace: "normal" }; })).toContain("deep");
  expect(read).toBeLessThan(200);
});
