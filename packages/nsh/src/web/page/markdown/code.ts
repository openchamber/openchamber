import { MarkdownPages } from "openchamber-native";

import type { PageElement } from "../dom";
import { attribute } from "../props";
import { same, type Block, type BlockOf, type Runs } from "./document";
import { colorOf, type Drawn, type MarkdownView } from "./view";

type Link = { start: number; end: number };
type Line = { element: PageElement; text: string; runs: string; links: string };

export type TokenLooks = { css: string; classOf: readonly string[] };

let tokens: TokenLooks | undefined;

export function tokenLooks(): TokenLooks {
  if (tokens) return tokens;
  const looks = MarkdownPages.tokenLooks();
  const known = new Map<string, string>();
  const rules: string[] = [];
  const nameOf = ({ color, bold, italic }: (typeof looks)[number]) => `${color} ${bold} ${italic}`;
  if (looks[0]) known.set(nameOf(looks[0]), "");
  const classOf = looks.map((look) => {
    const key = nameOf(look);
    let name = known.get(key);
    if (name === undefined) {
      known.set(key, name = `mdt-${known.size}`);
      rules.push(`.${name}{color:var(--md-${look.color});${look.bold ? "font-weight:700;" : ""}${look.italic ? "font-style:italic;" : ""}}`);
    }
    return name;
  });
  tokens = { css: rules.join(""), classOf };
  return tokens;
}

export const tokenColors = (): string[] => [...new Set(MarkdownPages.tokenLooks().map((look) => look.color))];

function fillLine(view: MarkdownView, element: PageElement, text: string, runs: Runs, links: readonly Link[], last: boolean): void {
  const document = element.ownerDocument;
  const { classOf } = tokenLooks();
  element.replaceChildren();
  let host = element;
  let link = 0;
  const put = (piece: string, look: string) => {
    if (!piece) return;
    const node = document.createTextNode(piece);
    if (!look) return void host.appendChild(node);
    const span = document.createElement("span");
    span.className = look;
    span.appendChild(node);
    host.appendChild(span);
  };
  const cut = (from: number, to: number, look: string) => {
    let start = from;
    while (start < to) {
      const next = links[link];
      if (!next || next.start >= to) break;
      if (start < next.start) put(text.slice(start, next.start), look);
      start = Math.max(start, next.start);
      if (host === element) {
        host = view.make("span", "md-cp");
        const code = text.slice(next.start, next.end);
        view.press(host, (modifiers) => view.options.pressCode(code, modifiers));
        element.appendChild(host);
      }
      const end = Math.min(to, next.end);
      put(text.slice(start, end), look);
      start = end;
      if (end === next.end) {
        host = element;
        link++;
      }
    }
    put(text.slice(start, to), look);
  };
  let from = 0;
  let to = 0;
  let look = "";
  for (let i = 0; i < runs.length; i += 2) {
    const next = classOf[runs[i + 1]!] ?? "";
    if (next !== look) {
      cut(from, to, look);
      from = to;
      look = next;
    }
    to += runs[i]!;
  }
  cut(from, to, look);
  host = element;
  if (!last || !text) put("\n", "");
}

function linksIn(all: readonly Link[], start: number, end: number): Link[] {
  return all.filter((link) => link.start < end && link.end > start)
    .map((link) => ({ start: Math.max(link.start, start) - start, end: Math.min(link.end, end) - start }));
}

export function drawCodeBlock(view: MarkdownView, first: BlockOf<"codeBlock">, key: string): Drawn<Block> & { links(): void; wrap(): void } {
  const { code: options } = view.options;
  const { language } = first;
  const element = view.make("div", "md-code", "codeBlock");
  element.setAttribute("dir", "ltr");
  const block = view.seam.reactive.signal(first);
  const slots: { drop(): void }[] = [];
  const add = (parent: PageElement, base: string, render: Parameters<MarkdownView["slot"]>[2]) => {
    const slot = view.slot("div", base, render);
    slots.push(slot);
    parent.appendChild(slot.element);
  };
  const slotted = view.seam.reactive.untracked(options.slotLanguages);
  const hasSlots = !slotted.length || slotted.some((name) => name.toLowerCase() === language?.toLowerCase());
  const app = { key: `code:${key}`, language: language ?? undefined, get code() { return block().code; } };
  const settled = (render: NonNullable<typeof options.before>) => () => view.options.streaming() ? null : render(app);
  if (options.header()) {
    const header = view.make("div", "md-ch", "codeBlockHeader");
    const name = language?.trim();
    if (name) {
      const label = view.make("span", "", "codeBlockLanguage");
      label.appendChild(element.ownerDocument.createTextNode(name));
      header.appendChild(label);
    }
    header.appendChild(view.make("div", "md-gap"));
    const { actions } = options;
    if (hasSlots && options.before) add(header, "md-cb", settled(options.before));
    if (actions) add(header, "md-cas", () => actions(() => block().code));
    element.appendChild(header);
  }
  const scroll = view.make("div", "md-cs", "codeBlockScroll");
  const pre = view.make("pre", "md-cc", "codeBlockCode");
  const body = view.make("code", options.numbers() ? "md-cn" : "");
  const number = options.numbers() ? colorOf(view.look("codeBlockLineNumber")) : "";
  if (number) body.style.setProperty("--md-number", number);
  const wrap = () => attribute(element, "data-wrap", options.wrap() || first.wrap === true);
  wrap();
  pre.appendChild(body);
  scroll.appendChild(pre);
  element.appendChild(scroll);
  if (hasSlots && options.below) add(element, "md-cbl", settled(options.below));

  const lines: Line[] = [];
  let shown = first;
  const show = (next: BlockOf<"codeBlock">) => {
    const text = next.code.endsWith("\n") ? next.code.slice(0, -1) : next.code;
    const rows = text.split("\n");
    const links = view.options.links(next.code);
    for (const gone of lines.splice(rows.length)) gone.element.remove();
    let start = 0;
    rows.forEach((row, i) => {
      const own = next.lines?.[i] ?? [row.length, 0];
      const last = i === rows.length - 1;
      const runs = `${own.join()}${last ? "." : ""}`;
      const found = links.length ? linksIn(links, start, start + row.length) : links;
      const marks = found.map((link) => `${link.start}-${link.end}`).join();
      start += row.length + 1;
      const now = lines[i];
      if (now && now.text === row && now.runs === runs && now.links === marks) return;
      const line = now?.element ?? element.ownerDocument.createElement("span");
      if (!now) {
        line.className = "md-ln";
        body.appendChild(line);
      }
      fillLine(view, line, row, own, found, last);
      lines[i] = { element: line, text: row, runs, links: marks };
    });
    shown = next;
  };
  show(first);
  const drawn = {
    element,
    wrap,
    links: () => show(shown),
    drop() {
      for (const slot of slots) slot.drop();
      view.codes.delete(drawn);
    },
    change(next: Block) {
      if (next.type !== "codeBlock" || next.language !== language || (next.wrap === true) !== (first.wrap === true)) return false;
      if (!same(next, shown)) {
        show(next);
        block.set(next);
      }
      return true;
    },
  };
  view.codes.add(drawn);
  return drawn;
}
