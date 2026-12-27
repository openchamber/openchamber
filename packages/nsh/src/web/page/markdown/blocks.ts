import { proseTextDirection } from "@/lib/i18n/textDirection";

import { disclosureIcon } from "../../../ui/markdown-code-actions";
import type { PageElement } from "../dom";
import { attribute } from "../props";
import { drawCodeBlock } from "./code";
import { blocksText, endsInFormula, inlineText, liveCustom, same, type Block, type BlockOf, type Footnote, type Inline } from "./document";
import { drawFormula } from "./formula";
import { dropPieces, followInlines, onlyImages, type Pieces, type Within } from "./inline";
import { drawTable } from "./table";
import { colorOf, dropAll, follow, read, type Drawn, type MarkdownView, type PartName } from "./view";

export type Place = { key: string; within: Within; inQuote: boolean; inBlock: boolean; bullets: number };
type DrawnBlock = Drawn<Block>;

const HEADINGS = ["heading1", "heading2", "heading3", "heading4", "heading5", "heading6"] as const;
const ALERTS = { note: "alertNote", tip: "alertTip", important: "alertImportant", warning: "alertWarning", caution: "alertCaution" } as const satisfies Record<string, PartName>;
const GLYPHS = { note: "i", tip: "✓", important: "i", warning: "!", caution: "!" };
const TOP: Place = { key: "", within: [], inQuote: false, inBlock: false, bullets: 0 };

const at = (place: Place, index: number): Place => ({ ...place, key: place.key ? `${place.key}.${index}` : String(index) });

export function followBlocks(view: MarkdownView, parent: PageElement, drawn: DrawnBlock[], next: readonly Block[], place = TOP, from = 0, lead = 0): void {
  follow(parent, drawn, next, (block, index) => draw(view, block, at(place, index)), from, lead);
}

function drawText(view: MarkdownView, element: PageElement, inlines: readonly Inline[], within: Within) {
  const pieces: Pieces = [];
  const show = (next: readonly Inline[]) => {
    followInlines(view, element, pieces, next, within);
    read(element, inlineText(next, true));
  };
  show(inlines);
  return { show, drop: () => dropPieces(pieces) };
}

function drawParagraph(view: MarkdownView, first: BlockOf<"paragraph">, place: Place): DrawnBlock {
  const images = onlyImages(first.content);
  const element = view.make(images ? "div" : "p", images ? "md-im" : "", "paragraph");
  element.setAttribute("data-align", first.align ?? "none");
  const text = drawText(view, element, first.content, place.within);
  const edges = (content: readonly Inline[]) => {
    attribute(element, "data-formula-first", endsInFormula(content, "start") ? "" : undefined);
    attribute(element, "data-formula-last", endsInFormula(content, "end") ? "" : undefined);
  };
  edges(first.content);
  return {
    element,
    drop: text.drop,
    change(next) {
      if (next.type !== "paragraph" || next.align !== first.align || onlyImages(next.content) !== images) return false;
      text.show(next.content);
      edges(next.content);
      return true;
    },
  };
}

function drawHeading(view: MarkdownView, first: BlockOf<"heading">): DrawnBlock {
  const element = view.make(`h${first.level}`, "", "heading", HEADINGS[first.level - 1] ?? "heading6");
  element.setAttribute("data-align", first.align ?? "none");
  const text = drawText(view, element, first.content, ["headingStrong"]);
  return {
    element,
    drop: text.drop,
    change(next) {
      if (next.type !== "heading" || next.level !== first.level || next.align !== first.align) return false;
      text.show(next.content);
      return true;
    },
  };
}

function drawQuote(view: MarkdownView, first: BlockOf<"blockquote">, place: Place): DrawnBlock {
  const { alert } = first;
  const element = view.make("blockquote", alert ? "md-al" : "", "blockquote", ...(alert ? ["alert", ALERTS[alert]] as const : []));
  const drawn: DrawnBlock[] = [];
  if (alert) {
    const icon = view.make("span", "md-ai", "alertIcon");
    icon.setAttribute("data-glyph", GLYPHS[alert]);
    element.setAttribute("data-alert", alert);
    element.appendChild(icon);
  }
  const inside: Place = { ...place, within: alert ? place.within : ["blockquoteStrong"], inQuote: true, inBlock: true };
  const show = (block: BlockOf<"blockquote">) => {
    followBlocks(view, element, drawn, block.children, inside, 0, alert ? 1 : 0);
    read(element, blocksText(block.children));
  };
  show(first);
  return {
    element,
    drop: () => dropAll(drawn),
    change(next) {
      if (next.type !== "blockquote" || next.alert !== alert) return false;
      show(next);
      return true;
    },
  };
}

type Item = BlockOf<"list">["items"][number];

function drawItem(view: MarkdownView, first: Item, ordered: boolean, place: Place): Drawn<Item> {
  const task = first.checked != null;
  const element = task ? view.make("li", "md-task", "listItem") : view.make("li", ordered ? "md-ol" : "md-ul", "listItem");
  if (task) {
    const checked = first.checked === true;
    const box = view.make("span", "md-box", "listMarker", "taskMarker", ...(checked ? ["taskMarkerChecked"] as const : []));
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", String(checked));
    if (checked) box.appendChild(view.make("span", view.look("taskCheckmark") ? "md-tick" : "md-check", "taskCheckmark"));
    element.appendChild(box);
  }
  const content = view.make("div", "md-lc", "listItemContent");
  element.appendChild(content);
  const drawn: DrawnBlock[] = [];
  const inside: Place = { ...place, inBlock: true, bullets: place.bullets + (ordered ? 0 : 1) };
  const show = (item: Item) => {
    followBlocks(view, content, drawn, item.children, inside);
    read(element, blocksText(item.children));
  };
  show(first);
  return {
    element,
    drop: () => dropAll(drawn),
    change(next) {
      if ((next.checked ?? null) !== (first.checked ?? null)) return false;
      show(next);
      return true;
    },
  };
}

function drawList(view: MarkdownView, first: BlockOf<"list">, place: Place): DrawnBlock {
  const ordered = first.ordered === true;
  const start = first.start ?? 1;
  const element = view.make(ordered ? "ol" : "ul", "", "list", ordered ? "orderedList" : "unorderedList");
  if (ordered && start !== 1) element.setAttribute("start", String(start));
  if (!ordered) element.setAttribute("data-depth", String(Math.min(place.bullets, 2)));
  const marker = colorOf(view.look("listMarker"));
  if (marker) element.style.setProperty("--md-marker", marker);
  const drawn: Drawn<Item>[] = [];
  const show = (list: BlockOf<"list">) => {
    element.classList.toggle("md-loose", list.loose === true);
    follow(element, drawn, list.items, (item, index) => drawItem(view, item, ordered, at(place, index)));
    const all = new Set(list.items.map((item) => proseTextDirection(blocksText(item.children))).filter(Boolean));
    if (all.size === 1 && all.has("rtl")) element.setAttribute("dir", "rtl");
    else element.removeAttribute("dir");
  };
  show(first);
  return {
    element,
    drop: () => dropAll(drawn),
    change(next) {
      if (next.type !== "list" || (next.ordered === true) !== ordered || (next.start ?? 1) !== start) return false;
      show(next);
      return true;
    },
  };
}

function drawDetails(view: MarkdownView, first: BlockOf<"details">, place: Place): DrawnBlock {
  const element = view.make("details", "", "details");
  if (first.open) element.setAttribute("open", "");
  const summary = view.make("summary", "", "summary", ...(place.inBlock ? [] : ["outerSummary"] as const));
  const icon = view.slot("span", `md-sm ${view.look("summaryMarker")}`.trim(), disclosureIcon);
  summary.appendChild(icon.element);
  const name = view.make("span", "md-sn");
  summary.appendChild(name);
  const { level } = first;
  const heading = level && view.make(`h${level}`, "", "heading", HEADINGS[level - 1] ?? "heading6");
  if (heading) name.appendChild(heading);
  const text = drawText(view, heading || name, first.summary, heading ? ["headingStrong"] : place.within);
  const body = view.make("div", "md-db");
  const drawn: DrawnBlock[] = [];
  followBlocks(view, body, drawn, first.children, place);
  element.appendChild(summary);
  element.appendChild(body);
  return {
    element,
    drop() {
      icon.drop();
      text.drop();
      dropAll(drawn);
    },
    change(next) {
      if (next.type !== "details" || next.level !== level) return false;
      text.show(next.summary);
      followBlocks(view, body, drawn, next.children, place);
      return true;
    },
  };
}

function drawCustom(view: MarkdownView, first: BlockOf<"custom">, place: Place): DrawnBlock {
  const { custom, blockClass } = view.options;
  if (custom) {
    const node = view.seam.reactive.signal(first);
    const shown = liveCustom(node);
    const dress = (block: BlockOf<"custom">) => `md-cu ${blockClass?.(block) ?? ""}`.trim();
    const slot = view.slot("div", dress(first), () => custom(shown));
    return {
      ...slot,
      change(next) {
        if (next.type !== "custom" || next.name !== first.name) return false;
        node.set(next);
        slot.element.className = dress(next);
        return true;
      },
    };
  }
  const element = view.make("div", "", "custom");
  const drawn: DrawnBlock[] = [];
  const show = (block: BlockOf<"custom">) => followBlocks(view, element, drawn, block.children?.length
    ? block.children
    : [{ type: "paragraph", content: block.content?.length ? block.content : [{ type: "text", text: block.text ?? "" }] }], place);
  show(first);
  return {
    element,
    drop: () => dropAll(drawn),
    change(next) {
      if (next.type !== "custom" || next.name !== first.name) return false;
      show(next);
      return true;
    },
  };
}

function drawStill(element: PageElement, first: Block): DrawnBlock {
  return { element, change: (next) => same(first, next) };
}

function drawMath(view: MarkdownView, first: BlockOf<"math">): DrawnBlock {
  return drawStill(drawFormula(view.make("div", "md-f"), first.tex, true, () => view.make("div", "md-math", "mathBlock")), first);
}

function draw(view: MarkdownView, block: Block, place: Place): DrawnBlock {
  switch (block.type) {
    case "paragraph": return drawParagraph(view, block, place);
    case "heading": return drawHeading(view, block);
    case "blockquote": return drawQuote(view, block, place);
    case "list": return drawList(view, block, place);
    case "codeBlock": return drawCodeBlock(view, block, place.key);
    case "table": return drawTable(view, block, place, followBlocks);
    case "details": return drawDetails(view, block, place);
    case "custom": return drawCustom(view, block, place);
    case "math": return drawMath(view, block);
    default: return drawStill(view.make("hr", "", "rule"), block);
  }
}

function drawNote(view: MarkdownView, first: Footnote): Drawn<Footnote> {
  const element = view.make("div", "md-fn", "footnote");
  const label = view.make("span", "md-fl", "footnoteLabel");
  label.setAttribute("data-n", `${first.index}.`);
  const body = view.make("div", "md-fb");
  element.appendChild(label);
  element.appendChild(body);
  const drawn: DrawnBlock[] = [];
  const show = (note: Footnote) => {
    followBlocks(view, body, drawn, note.children, { ...TOP, key: `f${note.index}` });
    read(element, blocksText(note.children));
  };
  show(first);
  return {
    element,
    drop: () => dropAll(drawn),
    change(next) {
      if (next.index !== first.index) return false;
      show(next);
      return true;
    },
  };
}

export type DrawnNotes = { element: PageElement; notes: Drawn<Footnote>[] };

export function followNotes(view: MarkdownView, root: PageElement, now: DrawnNotes | undefined, next: readonly Footnote[]): DrawnNotes | undefined {
  if (!next.length) {
    dropAll(now?.notes ?? []);
    now?.element.remove();
    return undefined;
  }
  const shown = now ?? { element: view.make("div", "md-fns", "footnotes"), notes: [] };
  follow(shown.element, shown.notes, next, (note) => drawNote(view, note));
  if (!now) root.appendChild(shown.element);
  return shown;
}
