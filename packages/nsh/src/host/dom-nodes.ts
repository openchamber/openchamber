import { namedNodeMap, type HostAttribute } from "./attributes";
import { inlineStyle } from "./inline-style";
import { asElement, asNode } from "./window";

export const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
export const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

const VOID_SERIALIZATION = new Set(["area", "base", "basefont", "bgsound", "br", "col", "embed", "frame", "hr", "img", "input", "keygen", "link", "meta", "param", "source", "track", "wbr"]);
const RAW_TEXT_PARENTS = new Set(["style", "script", "xmp", "iframe", "noembed", "noframes", "plaintext", "noscript"]);
const INVALID_ATTRIBUTE_NAME = /[\t\n\f\r />="'<]|^$/;
const SPACE = /[\t\n\f\r ]/;

export type ParsedChild = ParsedElement | ParsedText | ParsedComment;
export type ParsedParent = ParsedElement | ParsedDocument | ParsedFragment;
type Insertable = ParsedChild | string;
type AttributeTest = { readonly name: string; readonly value: string | null };
type CompoundSelector = { readonly tag: string | null; readonly id: string | null; readonly classes: readonly string[]; readonly attributes: readonly AttributeTest[] };

export function unsupported(member: string): Error {
  return new Error(`${member} is not supported on NSH's DOMParser documents`);
}

function notFound(): DOMException {
  return new DOMException("The node is not a child of this node.", "NotFoundError");
}

abstract class ParsedNode {
  parentNode: ParsedParent | null = null;
  readonly childNodes: ParsedChild[] = [];

  get firstChild(): ParsedChild | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): ParsedChild | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get parentElement(): ParsedElement | null {
    return this.parentNode instanceof ParsedElement ? this.parentNode : null;
  }

  get nextSibling(): ParsedChild | null {
    const self: ParsedNode = this;
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.findIndex((sibling) => sibling === self) + 1] ?? null;
  }

  get previousSibling(): ParsedChild | null {
    const self: ParsedNode = this;
    const siblings = this.parentNode?.childNodes ?? [];
    const index = siblings.findIndex((sibling) => sibling === self);
    return index > 0 ? (siblings[index - 1] ?? null) : null;
  }

  hasChildNodes(): boolean {
    return this.childNodes.length > 0;
  }

  contains(other: ParsedChild | ParsedParent | null): boolean {
    const self: ParsedNode = this;
    for (let node: ParsedChild | ParsedParent | null = other; node; node = node.parentNode) {
      if (node === self) return true;
    }
    return false;
  }
}

export class ParsedText extends ParsedNode {
  readonly nodeType = 3;
  readonly nodeName = "#text";

  constructor(public data: string) {
    super();
    asNode(this);
    Object.preventExtensions(this);
  }

  get textContent(): string {
    return this.data;
  }

  set textContent(value: string | null) {
    this.data = value ?? "";
  }

  get nodeValue(): string {
    return this.data;
  }

  remove(): void {
    detach(this);
  }
}

export class ParsedComment extends ParsedNode {
  readonly nodeType = 8;
  readonly nodeName = "#comment";

  constructor(public data: string) {
    super();
    asNode(this);
    Object.preventExtensions(this);
  }

  get textContent(): string {
    return this.data;
  }

  set textContent(value: string | null) {
    this.data = value ?? "";
  }

  remove(): void {
    detach(this);
  }
}

function detach(node: ParsedChild): void {
  const parent = node.parentNode;
  if (!parent) return;
  const index = parent.childNodes.indexOf(node);
  if (index !== -1) parent.childNodes.splice(index, 1);
  node.parentNode = null;
}

function insert(parent: ParsedParent, node: ParsedChild, before: ParsedChild | null): void {
  if (before !== null && before.parentNode !== parent) throw notFound();
  if (node instanceof ParsedElement && node.contains(parent)) throw new DOMException("The new child contains the parent.", "HierarchyRequestError");
  const reference = before === node ? node.nextSibling : before;
  detach(node);
  const index = reference === null ? parent.childNodes.length : parent.childNodes.indexOf(reference);
  parent.childNodes.splice(index, 0, node);
  node.parentNode = parent;
}

function nodesOf(items: readonly Insertable[]): ParsedChild[] {
  return items.map((item) => (item instanceof ParsedNode ? item : new ParsedText(String(item))));
}

function descendantElements(root: ParsedParent, into: ParsedElement[] = []): ParsedElement[] {
  for (const child of root.childNodes) {
    if (child instanceof ParsedElement) {
      into.push(child);
      descendantElements(child, into);
    }
  }
  return into;
}

function textOf(parent: ParsedParent): string {
  return parent.childNodes.map((child) => (child instanceof ParsedComment ? "" : child.textContent)).join("");
}

abstract class ParsedContainer extends ParsedNode {
  insertBefore<Inserted extends ParsedChild>(node: Inserted, child: ParsedChild | null): Inserted {
    insert(this.asParent(), node, child);
    return node;
  }

  appendChild<Appended extends ParsedChild>(node: Appended): Appended {
    insert(this.asParent(), node, null);
    return node;
  }

  removeChild<Removed extends ParsedChild>(child: Removed): Removed {
    if (child.parentNode !== this.asParent()) throw notFound();
    detach(child);
    return child;
  }

  append(...items: Insertable[]): void {
    for (const node of nodesOf(items)) insert(this.asParent(), node, null);
  }

  prepend(...items: Insertable[]): void {
    const first = this.firstChild;
    for (const node of nodesOf(items)) insert(this.asParent(), node, first);
  }

  get children(): ParsedElement[] {
    return this.childNodes.filter((child): child is ParsedElement => child instanceof ParsedElement);
  }

  get firstElementChild(): ParsedElement | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): ParsedElement | null {
    return this.children[this.children.length - 1] ?? null;
  }

  get childElementCount(): number {
    return this.children.length;
  }

  querySelector(selectors: string): ParsedElement | null {
    return this.querySelectorAll(selectors)[0] ?? null;
  }

  querySelectorAll(selectors: string): ParsedElement[] {
    const parsed = parseSelectors(selectors);
    return descendantElements(this.asParent()).filter((element) => matchesAny(element, parsed));
  }

  getElementsByTagName(name: string): ParsedElement[] {
    const wanted = name.toLowerCase();
    return descendantElements(this.asParent()).filter((element) => name === "*" || element.localName.toLowerCase() === wanted);
  }

  protected abstract asParent(): ParsedParent;
}

const reflectedAttribute = (name: string) => ({
  get(this: ParsedElement): string {
    return this.getAttribute(name) ?? "";
  },
  set(this: ParsedElement, value: string) {
    this.setAttribute(name, value);
  },
});

const reflectedUrl = (name: string) => ({
  get(this: ParsedElement): string {
    const value = this.getAttribute(name);
    if (value === null) return "";
    try {
      return new URL(value).href;
    } catch {
      throw unsupported(`Resolving the relative ${name} "${value}" (the document has no base URL)`);
    }
  },
  set(this: ParsedElement, value: string) {
    this.setAttribute(name, value);
  },
});

export class ParsedFragment extends ParsedContainer {
  readonly nodeType = 11;
  readonly nodeName = "#document-fragment";

  constructor() {
    super();
    asNode(this);
    Object.preventExtensions(this);
  }

  protected asParent(): ParsedParent {
    return this;
  }

  get textContent(): string {
    return textOf(this);
  }

  set textContent(value: string | null) {
    for (const child of [...this.childNodes]) detach(child);
    if (value) insert(this, new ParsedText(value), null);
  }

  getElementById(id: string): ParsedElement | null {
    return descendantElements(this).find((element) => element.getAttribute("id") === id) ?? null;
  }
}

export class ParsedElement extends ParsedContainer {
  readonly nodeType = 1;
  readonly isContentEditable = false;
  readonly #attributes: HostAttribute[] = [];
  #templateContent: ParsedFragment | null = null;

  constructor(readonly localName: string, readonly namespaceURI: string = HTML_NAMESPACE) {
    super();
    asElement(this);
    Object.preventExtensions(this);
  }

  protected asParent(): ParsedParent {
    return this;
  }

  get isTemplate(): boolean {
    return this.namespaceURI === HTML_NAMESPACE && this.localName === "template";
  }

  templateContent(): ParsedFragment {
    if (!this.isTemplate) throw unsupported(`content of a <${this.localName}>`);
    this.#templateContent ??= new ParsedFragment();
    return this.#templateContent;
  }

  get tagName(): string {
    return this.namespaceURI === HTML_NAMESPACE ? this.localName.toUpperCase() : this.localName;
  }

  get nodeName(): string {
    return this.tagName;
  }

  get textContent(): string {
    return textOf(this);
  }

  set textContent(value: string | null) {
    for (const child of [...this.childNodes]) detach(child);
    if (value) insert(this, new ParsedText(value), null);
  }

  #normalized(name: string): string {
    return this.namespaceURI === HTML_NAMESPACE ? name.toLowerCase() : name;
  }

  get attributes(): NamedNodeMap {
    return namedNodeMap(this.#attributes);
  }

  getAttribute(name: string): string | null {
    const wanted = this.#normalized(name);
    return this.#attributes.find((attribute) => attribute.name === wanted)?.value ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null;
  }

  getAttributeNames(): string[] {
    return this.#attributes.map((attribute) => attribute.name);
  }

  setAttribute(name: string, value: string): void {
    if (INVALID_ATTRIBUTE_NAME.test(name)) throw new DOMException(`"${name}" is not a valid attribute name.`, "InvalidCharacterError");
    const wanted = this.#normalized(name);
    const index = this.#attributes.findIndex((attribute) => attribute.name === wanted);
    const attribute = { name: wanted, value: String(value) };
    if (index === -1) this.#attributes.push(attribute);
    else this.#attributes.splice(index, 1, attribute);
  }

  removeAttribute(name: string): void {
    const wanted = this.#normalized(name);
    const index = this.#attributes.findIndex((attribute) => attribute.name === wanted);
    if (index !== -1) this.#attributes.splice(index, 1);
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.hasAttribute(name);
    if (on && !this.hasAttribute(name)) this.setAttribute(name, "");
    if (!on) this.removeAttribute(name);
    return on;
  }

  get innerHTML(): string {
    return serializeChildren(this);
  }

  set innerHTML(_markup: string) {
    throw unsupported("Assigning innerHTML");
  }

  get outerHTML(): string {
    return serializeElement(this);
  }

  set outerHTML(_markup: string) {
    throw unsupported("Assigning outerHTML");
  }

  get style(): Readonly<Record<string, string>> {
    return inlineStyle(this.getAttribute("style") ?? "");
  }

  matches(selectors: string): boolean {
    return matchesAny(this, parseSelectors(selectors));
  }

  closest(selectors: string): ParsedElement | null {
    const parsed = parseSelectors(selectors);
    for (let element: ParsedElement | null = this; element; element = element.parentElement) {
      if (matchesAny(element, parsed)) return element;
    }
    return null;
  }

  remove(): void {
    detach(this);
  }

  focus(): void {}

  blur(): void {}
}

const REFLECTED = { id: "id", className: "class", title: "title", lang: "lang", dir: "dir", type: "type", target: "target", rel: "rel", name: "name", httpEquiv: "http-equiv", alt: "alt", media: "media" } as const;

for (const [property, attribute] of Object.entries(REFLECTED)) Object.defineProperty(ParsedElement.prototype, property, { ...reflectedAttribute(attribute), configurable: true });
for (const attribute of ["href", "src"]) Object.defineProperty(ParsedElement.prototype, attribute, { ...reflectedUrl(attribute), configurable: true });
Object.defineProperty(ParsedElement.prototype, "content", {
  get(this: ParsedElement): ParsedFragment | string {
    return this.isTemplate ? this.templateContent() : (this.getAttribute("content") ?? "");
  },
  set(this: ParsedElement, value: string) {
    if (this.isTemplate) throw unsupported("Assigning a template's content");
    this.setAttribute("content", value);
  },
  configurable: true,
});

export class ParsedDocument extends ParsedContainer {
  readonly nodeType = 9;
  readonly nodeName = "#document";

  constructor() {
    super();
    asNode(this);
    const html = new ParsedElement("html");
    insert(this, html, null);
    insert(html, new ParsedElement("head"), null);
    insert(html, new ParsedElement("body"), null);
    Object.preventExtensions(this);
  }

  protected asParent(): ParsedParent {
    return this;
  }

  get textContent(): null {
    return null;
  }

  set textContent(_value: string | null) {}

  get documentElement(): ParsedElement | null {
    return this.firstElementChild;
  }

  get head(): ParsedElement | null {
    return this.documentElement?.children.find((child) => child.localName === "head") ?? null;
  }

  get body(): ParsedElement | null {
    return this.documentElement?.children.find((child) => child.localName === "body") ?? null;
  }

  get title(): string {
    return (this.querySelector("title")?.textContent ?? "").replace(/[\t\n\f\r ]+/g, " ").trim();
  }

  createElement(name: string): ParsedElement {
    return new ParsedElement(name.toLowerCase());
  }

  createTextNode(data: string): ParsedText {
    return new ParsedText(String(data));
  }

  createComment(data: string): ParsedComment {
    return new ParsedComment(String(data));
  }

  getElementById(id: string): ParsedElement | null {
    return descendantElements(this).find((element) => element.getAttribute("id") === id) ?? null;
  }
}

const UNSUPPORTED_MEMBERS = [
  "dataset", "classList", "innerText", "outerText", "insertAdjacentHTML", "insertAdjacentElement", "insertAdjacentText", "cloneNode",
  "replaceWith", "before", "after", "replaceChildren", "replaceChild", "getElementsByClassName", "getElementsByName",
  "shadowRoot", "attachShadow", "getBoundingClientRect", "getClientRects", "scrollIntoView", "click", "addEventListener", "removeEventListener",
  "dispatchEvent", "baseURI", "URL", "documentURI", "cookie", "defaultView", "forms", "images", "links", "scripts", "importNode", "adoptNode",
  "createDocumentFragment", "normalize", "isEqualNode", "isSameNode", "compareDocumentPosition", "getRootNode", "isConnected", "ownerDocument",
  "getAttributeNS", "setAttributeNS", "removeAttributeNS", "hasAttributeNS", "getAttributeNode", "setAttributeNode", "removeAttributeNode",
  "sheet", "slot", "prefix", "lookupNamespaceURI", "lookupPrefix", "elementFromPoint", "activeElement", "createRange", "createTreeWalker",
];

for (const member of UNSUPPORTED_MEMBERS) {
  if (member in ParsedNode.prototype) continue;
  Object.defineProperty(ParsedNode.prototype, member, {
    get() {
      throw unsupported(member);
    },
    set() {
      throw unsupported(member);
    },
    configurable: true,
  });
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/\u00a0/g, "&nbsp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/\u00a0/g, "&nbsp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function serializeChild(node: ParsedChild, parent: ParsedParent): string {
  if (node instanceof ParsedElement) return serializeElement(node);
  if (node instanceof ParsedComment) return `<!--${node.data}-->`;
  const raw = parent instanceof ParsedElement && parent.namespaceURI === HTML_NAMESPACE && RAW_TEXT_PARENTS.has(parent.localName);
  return raw ? node.data : escapeText(node.data);
}

function serializeChildren(parent: ParsedParent): string {
  const holder = parent instanceof ParsedElement && parent.isTemplate ? parent.templateContent() : parent;
  return holder.childNodes.map((child) => serializeChild(child, holder)).join("");
}

function serializeElement(element: ParsedElement): string {
  const attributes = [...element.attributes].map((attribute) => ` ${attribute.name}="${escapeAttribute(attribute.value)}"`).join("");
  const start = `<${element.localName}${attributes}>`;
  if (element.namespaceURI === HTML_NAMESPACE && VOID_SERIALIZATION.has(element.localName)) return start;
  return `${start}${serializeChildren(element)}</${element.localName}>`;
}

function selectorError(selectors: string): SyntaxError {
  return new SyntaxError(`NSH's DOMParser matches type, id, class and attribute selectors joined by commas, without combinators or pseudo-classes; "${selectors}" needs more`);
}

function parseSelectors(selectors: string): CompoundSelector[] {
  const list: CompoundSelector[] = [];
  let at = 0;
  const skipSpace = () => {
    while (at < selectors.length && SPACE.test(selectors.charAt(at))) at += 1;
  };
  const escape = (): string => {
    at += 1;
    const hex = /^[\da-fA-F]{1,6}/.exec(selectors.slice(at));
    if (hex) {
      at += hex[0].length;
      if (SPACE.test(selectors.charAt(at))) at += 1;
      const codePoint = Number.parseInt(hex[0], 16);
      return codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff) ? "\uFFFD" : String.fromCodePoint(codePoint);
    }
    if (at >= selectors.length || selectors.charAt(at) === "\n") throw selectorError(selectors);
    const character = String.fromCodePoint(selectors.codePointAt(at) ?? 0xfffd);
    at += character.length;
    return character;
  };
  const identifier = (): string => {
    let name = "";
    while (at < selectors.length) {
      const character = selectors.charAt(at);
      if (character === "\\") name += escape();
      else if (/[\w-]/.test(character) || character.charCodeAt(0) >= 0x80) {
        name += character;
        at += 1;
      } else {
        break;
      }
    }
    if (name === "") throw selectorError(selectors);
    return name;
  };
  const quoted = (quote: string): string => {
    at += 1;
    let value = "";
    while (at < selectors.length && selectors.charAt(at) !== quote) {
      if (selectors.charAt(at) === "\\") value += escape();
      else {
        value += selectors.charAt(at);
        at += 1;
      }
    }
    if (at >= selectors.length) throw selectorError(selectors);
    at += 1;
    return value;
  };
  const attributeTest = (): AttributeTest => {
    skipSpace();
    const attribute = identifier();
    skipSpace();
    let value: string | null = null;
    if (selectors.charAt(at) === "=") {
      at += 1;
      skipSpace();
      const quote = selectors.charAt(at);
      value = quote === "\"" || quote === "'" ? quoted(quote) : identifier();
      skipSpace();
    }
    if (selectors.charAt(at) !== "]") throw selectorError(selectors);
    at += 1;
    return { name: attribute, value };
  };
  for (;;) {
    skipSpace();
    const start = at;
    let tag: string | null = null;
    let id: string | null = null;
    const classes: string[] = [];
    const attributes: AttributeTest[] = [];
    if (selectors.charAt(at) === "*") at += 1;
    else if (/[a-zA-Z_\\]/.test(selectors.charAt(at)) || selectors.charCodeAt(at) >= 0x80) tag = identifier();
    for (;;) {
      const sign = selectors.charAt(at);
      if (sign === "#") {
        at += 1;
        id = identifier();
      } else if (sign === ".") {
        at += 1;
        classes.push(identifier());
      } else if (sign === "[") {
        at += 1;
        attributes.push(attributeTest());
      } else {
        break;
      }
    }
    if (at === start) throw selectorError(selectors);
    list.push({ tag, id, classes, attributes });
    skipSpace();
    if (at === selectors.length) return list;
    if (selectors.charAt(at) !== ",") throw selectorError(selectors);
    at += 1;
  }
}

function matchesCompound(element: ParsedElement, selector: CompoundSelector): boolean {
  if (selector.tag !== null && element.localName.toLowerCase() !== selector.tag.toLowerCase()) return false;
  if (selector.id !== null && element.getAttribute("id") !== selector.id) return false;
  const classes = (element.getAttribute("class") ?? "").split(/[\t\n\f\r ]+/);
  if (!selector.classes.every((name) => classes.includes(name))) return false;
  return selector.attributes.every((test) => {
    const value = element.getAttribute(test.name.toLowerCase());
    return test.value === null ? value !== null : value === test.value;
  });
}

function matchesAny(element: ParsedElement, selectors: readonly CompoundSelector[]): boolean {
  return selectors.some((selector) => matchesCompound(element, selector));
}

declare global {
  interface HTMLBaseElement {
    href: string;
    target: string;
  }

  interface HTMLMetaElement {
    content: string;
    httpEquiv: string;
    name: string;
  }

  interface HTMLScriptElement {
    type: string;
    src: string;
  }

  interface HTMLAnchorElement {
    href: string;
    target: string;
    rel: string;
  }

  interface HTMLLinkElement {
    href: string;
    rel: string;
  }

  interface HostElementTagNameMap {
    a: HTMLAnchorElement;
    base: HTMLBaseElement;
    link: HTMLLinkElement;
    meta: HTMLMetaElement;
    script: HTMLScriptElement;
  }

  interface DocumentFragment extends Node {
    querySelector<Found extends Element = Element>(selectors: string): Found | null;
    querySelectorAll<Found extends Element = Element>(selectors: string): Found[];
  }

  interface HTMLTemplateElement {
    readonly content: DocumentFragment;
  }

  interface Document extends Node {
    readonly documentElement: HTMLElement;
    readonly head: HTMLElement;
    readonly body: HTMLElement;
    readonly title: string;
    createElement<Name extends keyof HostElementTagNameMap>(name: Name): HostElementTagNameMap[Name];
    createElement(name: string): HTMLElement;
    createTextNode(data: string): Node;
    getElementById(id: string): HTMLElement | null;
    querySelector<Found extends Element = Element>(selectors: string): Found | null;
    querySelectorAll<Found extends Element = Element>(selectors: string): Found[];
  }
}
