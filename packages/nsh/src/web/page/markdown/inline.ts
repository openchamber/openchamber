import type { PageElement, PageNode } from "../dom";
import { attribute } from "../props";
import { liveCustom, ownLine, same, type Inline, type InlineOf } from "./document";
import { drawFormula } from "./formula";
import type { PageText } from "./page";
import type { MarkdownView, PartName } from "./view";

type Piece = {
  inline: Inline;
  node: PageNode;
  pieces?: Piece[];
  text?: PageText;
  set?(next: InlineOf<"custom">): void;
  drop?(): void;
};

const SHORT_CODE = 32;
const SAFE_HREF = /^(https?:|mailto:|#)/i;
const TAGS = {
  strong: ["strong", "strong"],
  emphasis: ["em", "emphasis"],
  strikethrough: ["del", "strikethrough"],
  underline: ["u", "underline"],
  highlight: ["mark", "highlight"],
  textStyle: ["span", "textStyle"],
  superscript: ["sup", "superscript"],
  subscript: ["sub", "subscript"],
  small: ["small", "small"],
} as const satisfies Partial<Record<Inline["type"], readonly [string, PartName]>>;

type Wrapper = InlineOf<keyof typeof TAGS>;

const isWrapper = (inline: Inline): inline is Wrapper => inline.type in TAGS;
const shellOf = (inline: Inline): string => JSON.stringify({ ...inline, content: null });

export type Within = readonly PartName[];

export function dressCode(view: MarkdownView, element: PageElement, code: string): void {
  const pressable = !element.closest("a") && view.options.pressable(code);
  element.className = `${pressable ? "md-cl" : "md-c"} ${view.look(pressable ? "codeLink" : "code")}`;
  view.press(element, pressable ? (modifiers) => view.options.pressCode(code, modifiers) : undefined);
}

function drawCode(view: MarkdownView, inline: InlineOf<"code">, inLink: boolean): Piece {
  const element = view.make("code", "", "code");
  const text = element.ownerDocument.createTextNode(inline.code);
  element.appendChild(text);
  attribute(element, "data-code", inline.code);
  attribute(element, "data-short", inline.code.length <= SHORT_CODE);
  if (inLink) element.className = `md-c ${view.look("code")}`;
  else dressCode(view, element, inline.code);
  return { inline, node: element, text };
}

function drawLink(view: MarkdownView, inline: InlineOf<"link">, within: Within): Piece {
  const element = view.make("a", "md-a", "link");
  if (SAFE_HREF.test(inline.url)) element.setAttribute("href", inline.url);
  if (inline.title) view.layer.prop(element, "tooltip", inline.title);
  view.press(element, (modifiers) => view.options.pressLink(inline.url, modifiers));
  if (!element.hasAttribute("tabindex")) element.tabIndex = 0;
  const pieces: Piece[] = [];
  followInlines(view, element, pieces, inline.content, within, inline);
  return { inline, node: element, pieces };
}

function drawImage(view: MarkdownView, inline: InlineOf<"image">, link: InlineOf<"link"> | undefined): Piece {
  const { image } = view.options;
  if (!image) return { inline, node: view.seam.root.ownerDocument.createTextNode(inline.alt ?? "") };
  let near: { key: string; drop(): void } | undefined;
  const slot = view.slot("span", "md-in md-pic", () => image(inline, { key: near?.key, link: link && { url: link.url, title: link.title } }), (element) => { near = view.options.near?.(element, inline.src); });
  return {
    inline, node: slot.element,
    drop() {
      near?.drop();
      slot.drop();
    },
  };
}

function drawCustom(view: MarkdownView, inline: InlineOf<"custom">, within: Within): Piece {
  const { custom } = view.options;
  if (custom) {
    const node = view.seam.reactive.signal(inline);
    const shown = liveCustom(node);
    const slot = view.slot("span", "md-in", () => custom(shown));
    return { inline, node: slot.element, set: (next) => node.set(next), drop: slot.drop };
  }
  const element = view.make("span", "", "custom");
  const pieces: Piece[] = [];
  followInlines(view, element, pieces, inline.content?.length ? inline.content : [{ type: "text", text: inline.text ?? "" }], within);
  return { inline, node: element, pieces };
}

function draw(view: MarkdownView, inline: Inline, within: Within, link: InlineOf<"link"> | undefined): Piece {
  const document = view.seam.root.ownerDocument;
  if (inline.type === "text") {
    const text = document.createTextNode(inline.text);
    return { inline, node: text, text };
  }
  if (isWrapper(inline)) {
    const [tag, part] = TAGS[inline.type];
    const element = view.make(tag, "", part, ...(inline.type === "strong" ? within : []));
    if (inline.type === "highlight" && inline.color) element.style.backgroundColor = inline.color;
    if (inline.type === "textStyle" && inline.color) element.style.color = inline.color;
    const pieces: Piece[] = [];
    followInlines(view, element, pieces, inline.content, within, link);
    return { inline, node: element, pieces };
  }
  if (inline.type === "code") return drawCode(view, inline, link !== undefined);
  if (inline.type === "link") return drawLink(view, inline, within);
  if (inline.type === "image") return drawImage(view, inline, link);
  if (inline.type === "custom") return drawCustom(view, inline, within);
  if (inline.type === "break") return { inline, node: document.createElement("br") };
  if (inline.type === "keyboard") {
    const element = view.make("kbd", "", "keyboard");
    const text = document.createTextNode(inline.text);
    element.appendChild(text);
    return { inline, node: element, text };
  }
  if (inline.type === "footnoteReference") {
    const element = view.make("a", "md-fr", "footnoteReference");
    element.setAttribute("data-n", String(inline.index));
    attribute(element, "aria-label", String(inline.index));
    view.press(element, (modifiers) => view.options.pressLink(`#footnote-${inline.label}`, modifiers));
    return { inline, node: element };
  }
  const display = ownLine(inline);
  return { inline, node: drawFormula(view.make("span", display ? "md-f md-fo" : "md-f"), inline.tex, display, () => view.make("code", "md-c", "math")) };
}

export function write(node: PageText, text: string): void {
  if (node.data === text) return;
  if (text.startsWith(node.data)) node.appendData(text.slice(node.data.length));
  else node.data = text;
}

function change(view: MarkdownView, piece: Piece, next: Inline, within: Within, link: InlineOf<"link"> | undefined): boolean {
  const { inline, text, pieces } = piece;
  if (inline.type !== next.type) return false;
  if (text && (next.type === "text" || next.type === "keyboard")) write(text, next.text);
  else if (pieces && next.type !== "custom" && "content" in next && shellOf(inline) === shellOf(next)) {
    const { node } = piece;
    if (!isHost(node)) return false;
    followInlines(view, node, pieces, next.content, within, next.type === "link" ? next : link);
  } else if (!same(inline, next)) {
    if (!piece.set || inline.type !== "custom" || next.type !== "custom" || inline.name !== next.name) return false;
    piece.set(next);
  }
  piece.inline = next;
  return true;
}

const isHost = (node: PageNode): node is PageElement => "tagName" in node;

export type Pieces = Piece[];

export function followInlines(view: MarkdownView, host: PageElement, pieces: Piece[], next: readonly Inline[], within: Within, link?: InlineOf<"link">): void {
  for (const gone of pieces.splice(next.length)) {
    dropPieces([gone]);
    gone.node.remove();
  }
  next.forEach((inline, i) => {
    const now = pieces[i];
    if (now && change(view, now, inline, within, link)) return;
    const made = draw(view, inline, within, link);
    host.insertBefore(made.node, now ? now.node : null);
    if (now) {
      dropPieces([now]);
      now.node.remove();
    }
    pieces[i] = made;
  });
}

export function dropPieces(pieces: readonly Piece[]): void {
  for (const piece of pieces) {
    piece.drop?.();
    if (piece.pieces) dropPieces(piece.pieces);
  }
}

export function onlyImages(inlines: readonly Inline[]): boolean {
  return inlines.length > 0 && inlines.every((inline) => inline.type === "image" || (inline.type === "link" && onlyImages(inline.content)));
}
