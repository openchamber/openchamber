import { afterAll, expect, test } from "bun:test";

import { createAccessibility } from "../../src/web/page/accessibility";
import { setProp } from "../../src/web/page/props";
import { createTemplates } from "../../src/web/page/template";

class Node {
  parentNode = null;
  childNodes = [];
  constructor(nodeType, data) { Object.assign(this, { nodeType, data }); }
  get firstChild() { return this.childNodes[0] ?? null; }
  beside(step) { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + step] ?? null; }
  get previousSibling() { return this.beside(-1); }
  get nextSibling() { return this.beside(1); }
  cloneNode() { return new Node(this.nodeType, this.data); }
  get outerHTML() { return this.data; }
}
class Element extends Node {
  tagName = "DIV";
  className = "";
  attributes = new Map();
  constructor() { super(1); }
  get ownerDocument() { return document; }
  get classList() { return { contains: (name) => this.className.split(" ").includes(name) }; }
  get firstElementChild() { return this.childNodes.find((node) => node.nodeType === 1) ?? null; }
  appendChild(node) { node.parentNode?.childNodes.splice(node.parentNode.childNodes.indexOf(node), 1); node.parentNode = this; this.childNodes.push(node); return node; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }
  cloneNode() {
    const copy = new Element();
    copy.className = this.className;
    copy.attributes = new Map(this.attributes);
    for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
    return copy;
  }
  get outerHTML() { return `<${this.className} ${JSON.stringify([...this.attributes])}>${this.childNodes.map((node) => node.outerHTML).join("")}</>`; }
}
const document = { createElement: () => new Element(), createTextNode: (data) => new Node(3, data) };
const before = globalThis.__nsh_page;
const plain = (value) => Object(value) !== value;
let owner = 0;
const seam = {
  reactive: { getOwner: () => owner },
  is: {
    callable: (value) => value instanceof Function,
    text: (value) => plain(value) && value !== true && value !== false && value != null,
    number: (value) => Number.isFinite(value),
    record: (value) => !plain(value) && !Array.isArray(value) && !(value instanceof Function),
    nothing: (value) => value == null || value === true || value === false,
  },
};
globalThis.__nsh_page = seam;
createAccessibility({ hears: () => false, seam }, { updateStop() {}, updateInside() {} });
afterAll(() => { globalThis.__nsh_page = before; });

let made = 0;
const templates = () => createTemplates(seam, {
  element(tag) {
    made++;
    const element = document.createElement("div");
    element.$page = { tag, owner, handlers: new Map(), heard: new Set() };
    return element;
  },
  text: (value) => document.createTextNode(String(value)),
  prop: setProp,
});
const html = (node) => node.outerHTML;

test("a copy is the piece as it was built, whatever happened to the one before", () => {
  const make = templates();
  const template = ["view", 1, ["class", "p-2", "testID", "row"],
    ["text", 0, ["class", "text-sm"], "Name"],
    ["view", 0, [], ["text", 1, ["accessibilityState", { disabled: true }], ["", 1, "one"], "two"]],
    ["view", 1, []]];
  made = 0;
  const first = make(template);
  const built = html(first[0]);
  setProp(first[0], "class", "p-8");
  setProp(first[1], "accessibilityState", {});
  first[3].appendChild(document.createTextNode("later"));
  owner = 7;
  const second = make(template);
  expect(made).toBe(5);
  expect(html(second[0])).toBe(built);
  expect(second[1].parentNode.parentNode).toBe(second[0]);
  expect(second[2].data).toBe("one");
  expect(second[3]).toBe(second[0].childNodes[2]);
  expect(second[1].$page).toMatchObject({ tag: "text", owner: 7, state: { disabled: true } });
  expect(second[0].$page.handlers).not.toBe(first[0].$page.handlers);
  setProp(second[1], "accessibilityState", {});
  expect(second[1].hasAttribute("aria-disabled")).toBe(false);
});

test("a piece with a prop that acts beyond its element is built again", () => {
  for (const [name, value] of [["disabled", true], ["autoFocus", false], ["scrollbar", false]]) {
    const make = templates();
    const template = ["view", 1, [name, value]];
    made = 0;
    make(template);
    make(template);
    expect(made).toBe(2);
  }
});

test("the inner element of a scroll view belongs to its own copy", () => {
  const make = templates();
  const template = ["scroll", 1, ["contentClass", "gap-2"], ["text", 1, [], "a"]];
  const [first] = make(template);
  setProp(first, "contentClass", "gap-8");
  const [second, text] = make(template);
  const content = second.$page.content;
  expect(content).toBe(second.firstElementChild);
  expect(content.className).toContain("gap-2");
  expect(text.parentNode).toBe(content);
  setProp(second, "contentClass", "gap-1");
  expect(content.className).toContain("gap-1");
});

test("a piece whose picture is not there yet is built again", () => {
  const make = createTemplates(seam, {
    element(tag) {
      made++;
      const element = document.createElement("div");
      element.$page = { tag, owner, handlers: new Map(), heard: new Set(), source: "a.svg" };
      return element;
    },
    text: () => { throw new Error("no text here"); },
    prop: setProp,
  });
  const template = ["image", 1, ["class", "size-4"]];
  made = 0;
  const [element] = make(template);
  make(template);
  expect(made).toBe(2);
  element.$page.shown = "a.svg";
  expect(made).toBe(2);
});

test("a piece whose element sets its own props is built again, so each copy has its own", () => {
  const make = createTemplates(seam, {
    element(tag) {
      const element = document.createElement("div");
      element.$page = { tag, owner, handlers: new Map(), heard: new Set(), set: (name, value) => element.setAttribute(name, value) };
      return element;
    },
    text: () => { throw new Error("no text here"); },
    prop: (element, name, value) => element.$page.set(name, value),
  });
  const template = ["canvas", 1, ["testID", "bar"]];
  const [first] = make(template);
  const [second] = make(template);
  second.$page.set("testID", "other");
  expect(first.attributes.get("testID")).toBe("bar");
  expect(second.attributes.get("testID")).toBe("other");
});

test("a scroll view's inner element given after its children takes them in", () => {
  const [view, text] = templates()(["scroll", 1, [], ["text", 1, [], "a"]]);
  setProp(view, "contentClass", "gap-2");
  expect(view.childNodes).toEqual([view.$page.content]);
  expect(text.parentNode).toBe(view.$page.content);
});
