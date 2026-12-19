import "../../src/host/install";

import { expect, test } from "nsh/test";

const PAGE = "<html><head><style>p{}</style><title>Q3 &amp; more</title></head><body><h1>Q3 report</h1><p>Revenue <b>up</b></p><script>steal()</script><table><tr><td>a</td><td>b</td></tr></table></body></html>";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

const outline = (node: Node, depth = 0): string[] => [
  `${"  ".repeat(depth)}${node.nodeType === Node.TEXT_NODE ? JSON.stringify(node.textContent) : node.nodeName}`,
  ...node.childNodes.flatMap((child) => outline(child, depth + 1)),
];

test("a page parses into head and body, with raw text kept whole and a table's implied tbody", () => {
  const parsed = parse(PAGE);
  if (!parsed.documentElement) throw new Error("no document element");
  expect(outline(parsed.documentElement)).toEqual([
    "HTML",
    "  HEAD",
    "    STYLE",
    "      \"p{}\"",
    "    TITLE",
    "      \"Q3 & more\"",
    "  BODY",
    "    H1",
    "      \"Q3 report\"",
    "    P",
    "      \"Revenue \"",
    "      B",
    "        \"up\"",
    "    SCRIPT",
    "      \"steal()\"",
    "    TABLE",
    "      TBODY",
    "        TR",
    "          TD",
    "            \"a\"",
    "          TD",
    "            \"b\"",
  ]);
  expect(parsed.title).toBe("Q3 & more");
});

test("querySelectorAll takes tag lists, ids, classes and attributes, and remove takes a node out", () => {
  const parsed = parse("<div id=main class=\"card wide\"><h2 data-step=one>One</h2><h3>Two</h3><svg><path d=x /></svg><p hidden>Three</p></div>");
  expect(parsed.querySelectorAll("h1, h2, h3").map((heading) => heading.textContent)).toEqual(["One", "Two"]);
  expect(parsed.querySelector("#main.card")?.nodeName).toBe("DIV");
  expect(parsed.querySelectorAll("[data-step=one], p[hidden]").map((element) => element.textContent)).toEqual(["One", "Three"]);
  parsed.querySelectorAll("svg").forEach((node) => node.remove());
  expect(parsed.body?.textContent).toBe("OneTwoThree");
});

test("a selector it cannot match exactly throws instead of answering wrong", () => {
  const parsed = parse("<ul><li>a</li></ul>");
  expect(() => parsed.querySelectorAll("ul li")).toThrow("NSH's DOMParser");
  expect(() => parsed.querySelectorAll("li:first-child")).toThrow("NSH's DOMParser");
  expect(() => parsed.querySelectorAll("ul > li")).toThrow("NSH's DOMParser");
  expect(() => new DOMParser().parseFromString("<a/>", "application/xml")).toThrow("text/html only");
});

test("entities decode, void elements take no children, and implied ends close paragraphs and list items", () => {
  const parsed = parse("<p>a &lt; b &#x2014; c&nbsp;d &unknown; <br>e<p>f<ul><li>g<li>h</ul>");
  const paragraphs = parsed.querySelectorAll("p");
  expect(paragraphs.map((paragraph) => paragraph.textContent)).toEqual(["a < b \u2014 c\u00a0d &unknown; e", "f"]);
  expect(parsed.querySelector("br")?.childNodes).toEqual([]);
  expect(parsed.querySelectorAll("li").map((item) => item.textContent)).toEqual(["g", "h"]);
  expect(parsed.querySelector("ul")?.parentElement?.nodeName).toBe("BODY");
});

test("parsed nodes are the seam's Node, Element and HTMLElement, with the DOM's node type constants", () => {
  const parsed = parse("<p>x</p>");
  const paragraph = parsed.querySelector("p");
  expect(parsed instanceof Node).toBe(true);
  expect(paragraph instanceof HTMLElement).toBe(true);
  expect(paragraph?.childNodes[0] instanceof Element).toBe(false);
  expect(paragraph?.childNodes[0]?.nodeType).toBe(Node.TEXT_NODE);
  expect(paragraph?.nodeType).toBe(Node.ELEMENT_NODE);
});

test("a received page locks down as receivedPageDocument does: new head nodes, reflected properties, outerHTML", () => {
  const page = parse("<html><head><title>T</title></head><body><p>x</p></body></html>");
  const data = page.createElement("script");
  data.type = "application/json";
  data.id = "oc-share-answer";
  data.textContent = "{\"a\":1}";
  page.head.insertBefore(data, page.head.firstChild);
  const meta = page.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = "default-src 'none'";
  page.head.insertBefore(meta, page.head.firstChild);
  expect(page.documentElement.outerHTML).toBe(
    "<html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\"><script type=\"application/json\" id=\"oc-share-answer\">{\"a\":1}</script><title>T</title></head><body><p>x</p></body></html>",
  );
});

test("attributes list in order with names and values, and innerHTML serializes what is left, as officeFrame cleans a page", () => {
  const page = parse("<body><a href=\"https://x.test\" onclick=\"steal()\" title=\"t\">x &amp; y</a></body>");
  const anchor = page.querySelector("a");
  if (!anchor) throw new Error("no anchor");
  expect(Array.from(anchor.attributes).map(({ name, value }) => [name, value])).toEqual([["href", "https://x.test"], ["onclick", "steal()"], ["title", "t"]]);
  anchor.removeAttribute("onclick");
  anchor.removeAttribute("href");
  anchor.setAttribute("data-oc-href", "https://x.test");
  expect(page.body.innerHTML).toBe("<a title=\"t\" data-oc-href=\"https://x.test\">x &amp; y</a>");
});

test("a relay page rewrites as inlineRelayHtmlDocument does: prepend, base, escaped namespaced attribute selectors, style text", () => {
  const page = parse("<html><head><base href=\"https://old.test/\"><style>a{background:url(x.png)}</style></head><body><svg><image xlink:href=\"pic.png\"/><use xlink:href=\"#icon\"/></svg><img src=\"a.png\"></body></html>");
  for (const node of page.querySelectorAll("base")) node.remove();
  const script = page.createElement("script");
  script.setAttribute("data-openchamber-inline-nav", "");
  script.textContent = "go()";
  page.head.prepend(script);
  const base = page.createElement("base");
  base.href = "https://new.test/";
  base.target = "_top";
  page.head.prepend(base);
  const linked = page.querySelectorAll("img[src], image[xlink\\:href], use[xlink\\:href]");
  expect(linked.map((node) => node.localName)).toEqual(["image", "use", "img"]);
  for (const node of linked) {
    for (const attribute of ["src", "xlink:href"]) {
      const value = node.getAttribute(attribute);
      if (value !== null) node.setAttribute(attribute, `data:${value}`);
    }
  }
  for (const node of page.querySelectorAll("style")) node.textContent = "a{}";
  expect(page.documentElement.outerHTML).toBe(
    "<html><head><base href=\"https://new.test/\" target=\"_top\"><script data-openchamber-inline-nav=\"\">go()</script><style>a{}</style></head><body><svg><image xlink:href=\"data:pic.png\"></image><use xlink:href=\"data:#icon\"></use></svg><img src=\"data:a.png\"></body></html>",
  );
});

test("serialization escapes text and attribute values, keeps raw text as it is and gives void elements no end tag", () => {
  const page = parse("<p title=\"a&quot;b&lt;\">1 &lt; 2&nbsp;&amp; 3 &gt; 0</p><script>if (a < b && c) {}</script><br><textarea>&lt;b&gt;</textarea>");
  expect(page.body.innerHTML).toBe("<p title=\"a&quot;b&lt;\">1 &lt; 2&nbsp;&amp; 3 &gt; 0</p><script>if (a < b && c) {}</script><br><textarea>&lt;b&gt;</textarea>");
});

test("an element's inline style and the elements of one tag can be read, as rich paste reads them", () => {
  const page = parse("<p style=\"FONT-WEIGHT: Bold !important; background: url('a;b.png'); font-style:italic\">x</p><div><P>y</P></div>");
  const [first, second] = [...page.getElementsByTagName("p")];
  expect(first?.style.fontWeight).toBe("bold");
  expect(first?.style.fontStyle).toBe("italic");
  expect(second?.style.fontWeight).toBe("");
  expect(page.body.getElementsByTagName("*").length).toBe(3);
});

test("what the parsed documents do not support throws instead of reading as undefined", () => {
  const page = parse("<p>x</p>");
  const paragraph = page.querySelector("p");
  if (!paragraph) throw new Error("no paragraph");
  const styled: { readonly tagName: string; readonly dataset?: object } = paragraph;
  expect(() => styled.dataset).toThrow("dataset is not supported");
  expect(() => Object.assign(paragraph, { innerHTML: "<b>y</b>" })).toThrow("Assigning innerHTML");
  expect(() => Object.assign(paragraph, { custom: 1 })).toThrow();
  const link = page.createElement("a");
  link.setAttribute("href", "relative/page");
  expect(() => link.href).toThrow("relative href");
  link.href = "https://x.test/a b";
  expect(link.href).toBe("https://x.test/a%20b");
  expect(() => paragraph.setAttribute("bad name", "1")).toThrow();
});

test("a template's contents go to its content fragment, out of the document's tree, even in head", () => {
  const page = parse("<html><head><template id=\"row\"><div>a</div><p>b</p></template><title>T</title></head><body><h1>t</h1><template><h2>hidden</h2></template></body></html>");
  const [inHead, inBody] = page.querySelectorAll<HTMLTemplateElement>("template");
  if (!inHead || !inBody) throw new Error("templates missing");
  expect(inHead.parentElement?.nodeName).toBe("HEAD");
  expect(page.head.querySelectorAll("title").length).toBe(1);
  expect(page.body.childNodes.map((child) => child.nodeName)).toEqual(["H1", "TEMPLATE"]);
  expect(page.querySelectorAll("div, p, h2")).toEqual([]);
  expect(page.querySelectorAll("h1, h2, h3").map((heading) => heading.textContent)).toEqual(["t"]);
  expect(page.body.textContent).toBe("t");
  expect(inHead.childNodes).toEqual([]);
  expect(inHead.content.querySelectorAll("div, p").map((element) => element.textContent)).toEqual(["a", "b"]);
  expect(inHead.innerHTML).toBe("<div>a</div><p>b</p>");
  expect(inBody.outerHTML).toBe("<template><h2>hidden</h2></template>");
});

const textOf = (html: string) => parse(`<p>${html}</p>`).querySelector("p")?.textContent;
const titleOf = (value: string) => parse(`<p title="${value}">`).querySelector("p")?.getAttribute("title");

test("named character references: the full set with a semicolon, the spec's legacy names without one", () => {
  expect(textOf("&notin; &amp &AMP &copy2024 &ampx &notit; &unknown; &amp;lt;")).toBe("\u2209 & & \u00a92024 &x \u00acit; &unknown; &lt;");
  expect(textOf("&nbspx &frac12x &Afr; &Afr")).toBe("\u00a0x \u00bdx \ud835\udd04 &Afr");
});

test("in an attribute, a legacy reference followed by = or a letter or digit stays as written", () => {
  expect(titleOf("?a=1&copy=2&amp;b")).toBe("?a=1&copy=2&b");
  expect(titleOf("&copy2 &copy x &amp &copy;")).toBe("&copy2 \u00a9 x & \u00a9");
});

test("numeric character references: leading zeros, Windows-1252 for 0x80-0x9F, U+FFFD for zero, surrogates and out of range", () => {
  expect(textOf("&#0000000065;&#x000000000041&#65")).toBe("AAA");
  expect(textOf("&#128;&#x9F;&#x81;&#x2014;")).toBe("\u20ac\u0178\u0081\u2014");
  expect(textOf("&#0;&#xD800;&#x110000;&#99999999999;")).toBe("\ufffd\ufffd\ufffd\ufffd");
  expect(textOf("&#; &#x; &#xG;")).toBe("&#; &#x; &#xG;");
});

const bodyOf = (html: string) => parse(html).body.innerHTML;

test("a heading start tag closes an open heading, and a heading end tag closes whichever heading is open", () => {
  expect(bodyOf("<h1>a<h2>b</h2>c")).toBe("<h1>a</h1><h2>b</h2>c");
  expect(bodyOf("<h1>a</h2>b")).toBe("<h1>a</h1>b");
  expect(bodyOf("<p>a<h3>b")).toBe("<p>a</p><h3>b</h3>");
});

test("p, li, dt, dd and option close as the tree builder closes them", () => {
  expect(bodyOf("<p>a<div>b</div>")).toBe("<p>a</p><div>b</div>");
  expect(bodyOf("<p>a<span>b<p>c")).toBe("<p>a<span>b</span></p><p>c</p>");
  expect(bodyOf("a</p>b")).toBe("a<p></p>b");
  expect(bodyOf("<ul><li>a<div>b<li>c</ul>")).toBe("<ul><li>a<div>b</div></li><li>c</li></ul>");
  expect(bodyOf("<ul><li>a<ul><li>b</ul><li>c</ul>")).toBe("<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>");
  expect(bodyOf("<dl><dt>a<dd>b<dt>c</dl>")).toBe("<dl><dt>a</dt><dd>b</dd><dt>c</dt></dl>");
  expect(bodyOf("<select><option>a<option>b<optgroup><option>c</select>")).toBe("<select><option>a</option><option>b</option><optgroup><option>c</option></optgroup></select>");
  expect(bodyOf("<div><span>a</div>c")).toBe("<div><span>a</span></div>c");
});
