import { HTML_NAMESPACE, MATHML_NAMESPACE, ParsedComment, ParsedDocument, ParsedElement, type ParsedParent, ParsedText, SVG_NAMESPACE } from "./dom-nodes";
import { decodeAttributeValue, decodeText } from "./html-entities";

const VOID_ELEMENTS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW_TEXT_ELEMENTS = new Set(["script", "style", "xmp", "iframe", "noembed", "noframes", "noscript"]);
const ESCAPABLE_RAW_TEXT_ELEMENTS = new Set(["textarea", "title"]);
const HEAD_ELEMENTS = new Set(["base", "link", "meta", "noscript", "script", "style", "template", "title"]);
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const CLOSES_PARAGRAPH = new Set([
  "address", "article", "aside", "blockquote", "center", "dd", "details", "dialog", "dir", "div", "dl", "dt", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "li", "listing", "main", "menu", "nav", "ol", "p", "plaintext",
  "pre", "search", "section", "summary", "table", "ul", "xmp",
]);
const CLOSED_IN_SCOPE = new Set([
  "address", "article", "aside", "blockquote", "button", "center", "dd", "details", "dialog", "dir", "div", "dl", "dt", "fieldset", "figcaption",
  "figure", "footer", "form", "header", "hgroup", "li", "listing", "main", "menu", "nav", "ol", "pre", "search", "section", "summary", "table",
  "tbody", "td", "template", "tfoot", "th", "thead", "tr", "ul",
]);
const SPECIAL = new Set([
  "address", "applet", "area", "article", "aside", "base", "basefont", "bgsound", "blockquote", "body", "br", "button", "caption", "center", "col",
  "colgroup", "dd", "details", "dir", "div", "dl", "dt", "embed", "fieldset", "figcaption", "figure", "footer", "form", "frame", "frameset", "h1",
  "h2", "h3", "h4", "h5", "h6", "head", "header", "hgroup", "hr", "html", "iframe", "img", "input", "keygen", "li", "link", "listing", "main",
  "marquee", "menu", "meta", "nav", "noembed", "noframes", "noscript", "object", "ol", "p", "param", "plaintext", "pre", "script", "search",
  "section", "select", "source", "style", "summary", "table", "tbody", "td", "template", "textarea", "tfoot", "th", "thead", "title", "tr",
  "track", "ul", "wbr", "xmp", "mi", "mo", "mn", "ms", "mtext", "annotation-xml", "foreignobject", "desc",
]);
const DEFAULT_SCOPE = new Set([
  "applet", "caption", "html", "table", "td", "th", "marquee", "object", "template", "mi", "mo", "mn", "ms", "mtext", "annotation-xml", "foreignobject", "desc", "title",
]);
const BUTTON_SCOPE = new Set([...DEFAULT_SCOPE, "button"]);
const LIST_ITEM_SCOPE = new Set([...DEFAULT_SCOPE, "ol", "ul"]);
const ITEM_SEARCH_PASSES = new Set(["address", "div", "p"]);
const TABLE_SECTIONS = new Set(["table", "tbody", "thead", "tfoot"]);
const SVG_INTEGRATION_POINTS = new Set(["foreignobject", "desc", "title"]);
const MATHML_INTEGRATION_POINTS = new Set(["mi", "mo", "mn", "ms", "mtext", "annotation-xml"]);
const FOREIGN_BREAKOUT = new Set([
  "b", "big", "blockquote", "body", "br", "center", "code", "dd", "div", "dl", "dt", "em", "embed", "h1", "h2", "h3", "h4", "h5", "h6", "head", "hr", "i", "img",
  "li", "listing", "menu", "meta", "nobr", "ol", "p", "pre", "ruby", "s", "small", "span", "strong", "strike", "sub", "sup", "table", "tt", "u", "ul", "var",
]);
const WHITESPACE = /^[\t\n\f\r ]*$/;

function present(element: ParsedElement | null): ParsedElement {
  if (!element) throw new Error("NSH's DOMParser lost the html, head or body element it created");
  return element;
}

class TreeBuilder {
  readonly #html: ParsedElement;
  readonly #head: ParsedElement;
  readonly #body: ParsedElement;
  readonly #open: ParsedElement[];
  #inBody = false;

  constructor(parsed: ParsedDocument) {
    this.#html = present(parsed.documentElement);
    this.#head = present(parsed.head);
    this.#body = present(parsed.body);
    this.#open = [this.#html, this.#head];
  }

  get #current(): ParsedElement {
    return this.#open[this.#open.length - 1] ?? this.#body;
  }

  get #insertionParent(): ParsedParent {
    const current = this.#current;
    return current.isTemplate ? current.templateContent() : current;
  }

  #inTemplate(): boolean {
    return this.#open.some((element) => element.isTemplate);
  }

  #enterBody(): void {
    if (this.#inBody) return;
    this.#inBody = true;
    this.#open.splice(1, this.#open.length - 1, this.#body);
  }

  #create(name: string): ParsedElement {
    if (name === "svg") return new ParsedElement(name, SVG_NAMESPACE);
    if (name === "math") return new ParsedElement(name, MATHML_NAMESPACE);
    const parent = this.#current;
    const integration = parent.namespaceURI === SVG_NAMESPACE ? SVG_INTEGRATION_POINTS.has(parent.localName) : MATHML_INTEGRATION_POINTS.has(parent.localName);
    if (parent.namespaceURI === HTML_NAMESPACE || integration) return new ParsedElement(name === "image" ? "img" : name, HTML_NAMESPACE);
    return new ParsedElement(name, parent.namespaceURI);
  }

  #openIndex(name: string, boundaries: ReadonlySet<string>): number {
    for (let index = this.#open.length - 1; index > 0; index -= 1) {
      const element = this.#open[index];
      if (!element) continue;
      if (element.localName === name) return index;
      if (boundaries.has(element.localName)) return -1;
    }
    return -1;
  }

  #closeTo(name: string, boundaries: ReadonlySet<string>): void {
    const index = this.#openIndex(name, boundaries);
    if (index > 0) this.#open.length = index;
  }

  #closeItem(names: ReadonlySet<string>): void {
    for (let index = this.#open.length - 1; index > 0; index -= 1) {
      const element = this.#open[index];
      if (!element) continue;
      if (names.has(element.localName)) {
        this.#open.length = index;
        return;
      }
      if (SPECIAL.has(element.localName) && !ITEM_SEARCH_PASSES.has(element.localName)) return;
    }
  }

  #headingIndex(): number {
    for (let index = this.#open.length - 1; index > 0; index -= 1) {
      const element = this.#open[index];
      if (!element) continue;
      if (HEADINGS.has(element.localName)) return index;
      if (DEFAULT_SCOPE.has(element.localName)) return -1;
    }
    return -1;
  }

  #breakOutOfForeignContent(): void {
    while (this.#open.length > 2 && this.#current.namespaceURI !== HTML_NAMESPACE) this.#open.pop();
  }

  text(data: string): void {
    if (data === "") return;
    const inTemplate = this.#inTemplate();
    if (!this.#inBody && !inTemplate && WHITESPACE.test(data)) return;
    if (!inTemplate) this.#enterBody();
    const parent = this.#insertionParent;
    const last = parent.childNodes[parent.childNodes.length - 1];
    if (last instanceof ParsedText) last.data += data;
    else parent.appendChild(new ParsedText(data));
  }

  rawText(data: string): void {
    if (data !== "") this.#insertionParent.appendChild(new ParsedText(data));
  }

  comment(data: string): void {
    this.#insertionParent.appendChild(new ParsedComment(data));
  }

  start(name: string, attributes: ReadonlyMap<string, string>, selfClosing: boolean): ParsedElement {
    const adopt = (element: ParsedElement) => {
      for (const [attribute, value] of attributes) if (!element.hasAttribute(attribute)) element.setAttribute(attribute, value);
      return element;
    };
    const inTemplate = this.#inTemplate();
    if (inTemplate && (name === "html" || name === "head" || name === "body")) return this.#current;
    if (name === "html") return adopt(this.#html);
    if (name === "head" && !this.#inBody) return adopt(this.#head);
    if (name === "body") {
      this.#enterBody();
      return adopt(this.#body);
    }
    if (this.#current.namespaceURI !== HTML_NAMESPACE && FOREIGN_BREAKOUT.has(name)) this.#breakOutOfForeignContent();
    if (!inTemplate && (this.#inBody || !HEAD_ELEMENTS.has(name))) this.#enterBody();
    if (name === "li") this.#closeItem(new Set(["li"]));
    if (name === "dd" || name === "dt") this.#closeItem(new Set(["dd", "dt"]));
    if (CLOSES_PARAGRAPH.has(name)) this.#closeTo("p", BUTTON_SCOPE);
    if (HEADINGS.has(name) && HEADINGS.has(this.#current.localName)) this.#open.pop();
    if ((name === "option" || name === "optgroup") && this.#current.localName === "option") this.#open.pop();
    if (name === "tr" || name === "td" || name === "th") {
      this.#closeTo("td", new Set(["table", "tr"]));
      this.#closeTo("th", new Set(["table", "tr"]));
      if (name === "tr") this.#closeTo("tr", new Set(["table"]));
      if (this.#current.localName === "table") this.#push(new ParsedElement("tbody"));
      if (name !== "tr" && TABLE_SECTIONS.has(this.#current.localName)) this.#push(new ParsedElement("tr"));
    }
    const element = adopt(this.#create(name));
    this.#insertionParent.appendChild(element);
    const html = element.namespaceURI === HTML_NAMESPACE;
    const closesItself = (html && VOID_ELEMENTS.has(element.localName)) || (selfClosing && !html);
    if (!closesItself) this.#open.push(element);
    return element;
  }

  #push(element: ParsedElement): void {
    this.#insertionParent.appendChild(element);
    this.#open.push(element);
  }

  end(name: string): void {
    if (name === "html" || name === "body" || name === "head") return;
    if (name === "br") {
      this.start("br", new Map(), false);
      return;
    }
    if (name === "p") {
      if (this.#openIndex("p", BUTTON_SCOPE) < 0) {
        if (!this.#inTemplate()) this.#enterBody();
        this.#insertionParent.appendChild(new ParsedElement("p"));
      }
      this.#closeTo("p", BUTTON_SCOPE);
      return;
    }
    if (HEADINGS.has(name)) {
      const index = this.#headingIndex();
      if (index > 0) this.#open.length = index;
      return;
    }
    if (CLOSED_IN_SCOPE.has(name)) {
      this.#closeTo(name, name === "li" ? LIST_ITEM_SCOPE : DEFAULT_SCOPE);
      return;
    }
    for (let index = this.#open.length - 1; index > 0; index -= 1) {
      const element = this.#open[index];
      if (!element) continue;
      if (element.localName === name) {
        this.#open.length = index;
        return;
      }
      if (element.namespaceURI === HTML_NAMESPACE && SPECIAL.has(element.localName)) return;
    }
  }
}

type Tag = { readonly name: string; readonly attributes: Map<string, string>; readonly selfClosing: boolean; readonly end: number };

const isSpace = (character: string) => character === " " || character === "\n" || character === "\t" || character === "\r" || character === "\f";

function readStartTag(source: string, open: number): Tag | null {
  let at = open + 1;
  const nameStart = at;
  while (at < source.length && !isSpace(source.charAt(at)) && source.charAt(at) !== "/" && source.charAt(at) !== ">") at += 1;
  const name = source.slice(nameStart, at).toLowerCase();
  const attributes = new Map<string, string>();
  let selfClosing = false;
  while (at < source.length) {
    const character = source.charAt(at);
    if (isSpace(character)) {
      at += 1;
    } else if (character === ">") {
      return { name, attributes, selfClosing, end: at + 1 };
    } else if (character === "/") {
      selfClosing = source.charAt(at + 1) === ">";
      at += 1;
    } else {
      const attributeStart = at;
      while (at < source.length && !isSpace(source.charAt(at)) && source.charAt(at) !== "/" && source.charAt(at) !== ">" && (source.charAt(at) !== "=" || at === attributeStart)) at += 1;
      const attribute = source.slice(attributeStart, at).toLowerCase();
      while (at < source.length && isSpace(source.charAt(at))) at += 1;
      let value = "";
      if (source.charAt(at) === "=") {
        at += 1;
        while (at < source.length && isSpace(source.charAt(at))) at += 1;
        const quote = source.charAt(at);
        if (quote === "\"" || quote === "'") {
          const close = source.indexOf(quote, at + 1);
          if (close === -1) return null;
          value = source.slice(at + 1, close);
          at = close + 1;
        } else {
          const valueStart = at;
          while (at < source.length && !isSpace(source.charAt(at)) && source.charAt(at) !== ">") at += 1;
          value = source.slice(valueStart, at);
        }
      }
      if (!attributes.has(attribute)) attributes.set(attribute, decodeAttributeValue(value));
    }
  }
  return null;
}

type RawTextSpan = { readonly contentEnd: number; readonly end: number };

function rawTextEnd(source: string, name: string, from: number): RawTextSpan {
  const closing = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, "gi");
  closing.lastIndex = from;
  const match = closing.exec(source);
  if (!match) return { contentEnd: source.length, end: source.length };
  const close = source.indexOf(">", match.index);
  return { contentEnd: match.index, end: close === -1 ? source.length : close + 1 };
}

function parseHtmlDocument(source: string): ParsedDocument {
  const parsed = new ParsedDocument();
  const builder = new TreeBuilder(parsed);
  let at = 0;
  while (at < source.length) {
    const open = source.indexOf("<", at);
    if (open === -1) {
      builder.text(decodeText(source.slice(at)));
      break;
    }
    if (open > at) builder.text(decodeText(source.slice(at, open)));
    at = open;
    const next = source.charAt(at + 1);
    if (source.startsWith("<!--", at)) {
      const close = source.indexOf("-->", at + 4);
      builder.comment(source.slice(at + 4, close === -1 ? source.length : close));
      at = close === -1 ? source.length : close + 3;
    } else if (next === "!" || next === "?") {
      const close = source.indexOf(">", at);
      at = close === -1 ? source.length : close + 1;
    } else if (next === "/") {
      const close = source.indexOf(">", at);
      if (close === -1) break;
      const name = /^[a-zA-Z][^\t\n\f\r />]*/.exec(source.slice(at + 2, close))?.[0];
      if (name) builder.end(name.toLowerCase());
      at = close + 1;
    } else if (/[a-zA-Z]/.test(next)) {
      const tag = readStartTag(source, at);
      if (!tag) break;
      const element = builder.start(tag.name, tag.attributes, tag.selfClosing);
      at = tag.end;
      const html = element.namespaceURI === HTML_NAMESPACE;
      if (html && (RAW_TEXT_ELEMENTS.has(tag.name) || ESCAPABLE_RAW_TEXT_ELEMENTS.has(tag.name))) {
        const raw = rawTextEnd(source, tag.name, at);
        const content = source.slice(at, raw.contentEnd);
        builder.rawText(ESCAPABLE_RAW_TEXT_ELEMENTS.has(tag.name) ? decodeText(content) : content);
        builder.end(tag.name);
        at = raw.end;
      }
    } else {
      builder.text("<");
      at += 1;
    }
  }
  return parsed;
}

class HostDOMParser {
  parseFromString(source: string, type: string): ParsedDocument {
    if (type !== "text/html") throw new TypeError(`NSH's DOMParser parses text/html only, not ${type}`);
    return parseHtmlDocument(String(source));
  }
}

if (!("DOMParser" in globalThis)) Object.defineProperty(globalThis, "DOMParser", { value: HostDOMParser, writable: true, configurable: true });

declare global {
  type DOMParserSupportedType = "text/html" | "text/xml" | "application/xml" | "application/xhtml+xml" | "image/svg+xml";

  interface DOMParser {
    parseFromString(source: string, type: DOMParserSupportedType): Document;
  }

  var DOMParser: { readonly prototype: DOMParser; new (): DOMParser };
}
