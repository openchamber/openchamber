import type { PageElement, PageNode } from "../dom";
import type { PageSeam } from "../seam";
import { highlightsOf, type PageHighlight, type PageText, type TextRange } from "./page";

export type MarkStyle = "chat" | "find" | "quiet";
export type Marks = { terms: readonly string[]; current: number | null; style: MarkStyle };

type Found = { start: number; end: number };

const TEXT = 3;
const isText = (node: PageNode): node is PageText => node.nodeType === TEXT;
const isElement = (node: PageNode): node is PageElement => node.nodeType === 1;
const width = (char: string): number => new TextEncoder().encode(char).length;

function lower(text: string): string | null {
  const lowered = text.toLowerCase();
  if (/^[\0-\x7f]*$/.test(text)) return lowered;
  for (const char of text) if (width(char) !== width(char.toLowerCase())) return null;
  return lowered.length === text.length ? lowered : null;
}

export function findTerms(text: string, terms: readonly string[]): Found[] {
  const lowered = lower(text);
  if (lowered === null) return [];
  const found: Found[] = [];
  for (const term of terms) {
    for (let at = lowered.indexOf(term); at >= 0; at = lowered.indexOf(term, at + term.length)) found.push({ start: at, end: at + term.length });
  }
  return found.sort((a, b) => a.start - b.start);
}

function eachText(node: PageElement, see: (texts: PageText[]) => void): void {
  for (const child of node.childNodes) {
    if (isText(child)) see([child]);
    else if (isElement(child) && !/\bmd-(cu|in|ch|cb|cbl|ta|f)\b/.test(child.className)) {
      if (child.className.includes("md-cs")) {
        const texts: PageText[] = [];
        const collect = (inside: PageElement) => {
          for (const part of inside.childNodes) {
            if (isText(part)) texts.push(part);
            else if (isElement(part)) collect(part);
          }
        };
        collect(child);
        see(texts);
      } else eachText(child, see);
    }
  }
}

export function createSearch(seam: PageSeam, root: PageElement) {
  const document = root.ownerDocument;
  const { Highlight } = document.defaultView;
  const highlights = highlightsOf(document.defaultView);
  let shown: { mark: PageHighlight; range: TextRange }[] = [];
  let current: { range: TextRange; at: PageNode | undefined } | null = null;
  const markOf = (name: string): PageHighlight | undefined => {
    if (!Highlight || !highlights) return undefined;
    const known = highlights.get(name);
    if (known) return known;
    const made = new Highlight();
    highlights.set(name, made);
    return made;
  };
  const clear = () => {
    for (const { mark, range } of shown) mark.delete(range);
    shown = [];
    current = null;
  };
  const rangeOf = (texts: readonly PageText[], { start, end }: Found): TextRange => {
    const range = document.createRange();
    let at = 0;
    for (const text of texts) {
      const next = at + text.data.length;
      if (start >= at && start < next) range.setStart(text, start - at);
      if (end > at && end <= next) {
        range.setEnd(text, end - at);
        break;
      }
      at = next;
    }
    return range;
  };
  return {
    clear,
    show(marks: Marks | null) {
      clear();
      const terms = marks?.terms.filter(Boolean).map((term) => term.toLowerCase()) ?? [];
      if (!marks || !terms.length) return;
      let order = 0;
      eachText(root, (texts) => {
        const [only] = texts;
        const text = texts.length === 1 && only ? only.data : texts.map((part) => part.data).join("");
        for (const found of findTerms(text, terms)) {
          const range = rangeOf(texts, found);
          const isCurrent = order++ === marks.current;
          if (isCurrent) current = { range, at: texts[0] };
          const mark = markOf(`md-${marks.style}${isCurrent ? "-now" : ""}`);
          mark?.add(range);
          if (mark) shown.push({ mark, range });
        }
      });
    },
    place(): { top: number; height: number } | null {
      if (!current) return null;
      const [line] = Array.from(current.range.getClientRects());
      const top = root.getBoundingClientRect().top;
      if (line && line.height > 0) return { top: line.top - top, height: line.height };
      const box = current.at?.parentNode?.closest("details:not([open])")?.firstElementChild?.getBoundingClientRect();
      if (box) return { top: box.top - top, height: box.height };
      return null;
    },
  };
}
