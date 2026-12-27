import { computed, signal, untracked } from "nsh";
import type { Accessor, Bounds, Point } from "nsh";
import type { PartShownText, TextViewHighlight, TextViewHighlightRect } from "openchamber-native";

import { locateChatQuote, type ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import { CHAT_QUOTE_CONTEXT_LENGTH } from "@/lib/chatQuoteAnchorContract";

import type { PageSpan } from "./transcript-search";

export type Quote = { messageId: string; anchor: ChatQuoteAnchor };
export type QuoteMark = Quote & { id: string; focused: boolean };
export type CopiedPlace = { partId: string; offset: number };

export type PartQuotes = {
  partHighlights: (partId: string) => readonly TextViewHighlight[];
  reportLayout: (partId: string, view: PlacedView, rects: readonly TextViewHighlightRect[]) => void;
  dropLayout: (partId: string) => void;
};

type Span = { start: number; end: number };
type PlacedView = { measure: () => Promise<{ pagePosition: Point } | null> };
type Layout = { view: PlacedView; rects: readonly TextViewHighlightRect[] };

const FLASH = "quote-flash";
const NO_HIGHLIGHTS: readonly TextViewHighlight[] = [];
const NOTHING: ReadonlyMap<string, TextViewHighlight[]> = new Map();
const SPACE = /[\s\uFFFC]/;
const LIST_MARKER = /^(?:[•◦▪☐☑]|\d+\.|[a-z]\.|[ivxl]+\.)[ \t]/gm;

function withoutSpaces(text: string) {
  const at: number[] = [];
  let kept = "";
  for (let index = 0; index < text.length; index += 1) {
    if (SPACE.test(text[index])) continue;
    kept += text[index];
    at.push(index);
  }
  return { kept, at };
}

export function findCopied(stream: string, copied: string, near: number): Span | null {
  const shown = withoutSpaces(stream);
  const find = (text: string): Span | null => {
    const { kept } = withoutSpaces(text);
    if (!kept) return null;
    let best: number | null = null;
    for (let index = shown.kept.indexOf(kept); index >= 0; index = shown.kept.indexOf(kept, index + 1)) {
      if (best === null || Math.abs(shown.at[index] - near) < Math.abs(shown.at[best] - near)) best = index;
    }
    if (best === null) return null;
    let start = shown.at[best];
    let end = shown.at[best + kept.length - 1] + 1;
    for (let left = text.length - text.trimStart().length; left > 0 && start > 0 && SPACE.test(stream[start - 1]); left -= 1) start -= 1;
    for (let left = text.length - text.trimEnd().length; left > 0 && end < stream.length && SPACE.test(stream[end]); left -= 1) end += 1;
    return { start, end };
  };
  return find(copied) ?? find(copied.replace(LIST_MARKER, ""));
}

export function shownPlace({ text, blocks }: PartShownText, offset: number): number {
  const index = blocks.findLastIndex((block) => block.copied <= offset);
  if (index < 0) return 0;
  const end = blocks[index + 1]?.at ?? text.length;
  return Math.min(blocks[index].at + offset - blocks[index].copied, end);
}

const union = (rects: readonly Bounds[]): Bounds | null => {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((rect) => rect.origin.x));
  const top = Math.min(...rects.map((rect) => rect.origin.y));
  const right = Math.max(...rects.map((rect) => rect.origin.x + rect.size.width));
  const bottom = Math.max(...rects.map((rect) => rect.origin.y + rect.size.height));
  return { origin: { x: left, y: top }, size: { width: right - left, height: bottom - top } };
};

const contains = ({ origin, size }: Bounds, { x, y }: Point) =>
  x >= origin.x && x <= origin.x + size.width && y >= origin.y && y <= origin.y + size.height;

export function createTranscriptQuotes(lookup: {
  revision: Accessor<number>;
  textPartsOf: (messageId: string) => readonly string[];
  partText: (partId: string) => PartShownText;
}) {
  const marks = signal<readonly QuoteMark[]>([]);
  const flashed = signal<Quote | null>(null);
  const layouts = new Map<string, Layout>();
  const watchers = new Set<() => void>();

  const read = (messageId: string) => {
    let text = "";
    const parts = lookup.textPartsOf(messageId).map((partId) => {
      const shown = lookup.partText(partId);
      const start = text.length;
      text += shown.text;
      return { partId, shown, start, end: text.length };
    });
    return { text, parts };
  };
  type Read = ReturnType<typeof read>;

  const pieces = (message: Read, { anchor }: Quote) => {
    const start = anchor.page ? null : locateChatQuote(message.text, anchor);
    if (start === null) return [];
    const end = start + anchor.text.length;
    return message.parts
      .filter((part) => part.start < end && part.end > start)
      .map((part) => ({ partId: part.partId, start: Math.max(start, part.start) - part.start, end: Math.min(end, part.end) - part.start }));
  };

  const highlights = computed(() => {
    const flash = flashed();
    const quotes = [...marks(), ...(flash ? [{ ...flash, id: FLASH, focused: true }] : [])];
    if (quotes.length === 0) return NOTHING;
    lookup.revision();
    const messages = new Map<string, Read>();
    const byPart = new Map<string, TextViewHighlight[]>();
    for (const quote of quotes) {
      const message = messages.get(quote.messageId) ?? read(quote.messageId);
      messages.set(quote.messageId, message);
      for (const { partId, start, end } of pieces(message, quote)) {
        byPart.set(partId, [...(byPart.get(partId) ?? []), { id: quote.id, start, end, current: quote.focused }]);
      }
    }
    return byPart;
  });

  const placed = async (): Promise<{ id: string; bounds: Bounds }[]> => {
    const drawn = await Promise.all([...layouts.values()].map(async ({ view, rects }) => {
      const at = await view.measure();
      return at ? rects.map((rect) => ({
        id: rect.id,
        bounds: { origin: { x: at.pagePosition.x + rect.left, y: at.pagePosition.y + rect.top }, size: { width: rect.width, height: rect.height } },
      })) : [];
    }));
    return drawn.flat();
  };
  const boundsOf = async (id: string) => union((await placed()).filter((rect) => rect.id === id).map((rect) => rect.bounds));

  return {
    mark(next: readonly QuoteMark[]) {
      marks.set(next);
    },
    flash(quote: Quote | null) {
      flashed.set(quote);
    },
    partHighlights: (partId: string) => highlights().get(partId) ?? NO_HIGHLIGHTS,
    reportLayout(partId: string, view: PlacedView, rects: readonly TextViewHighlightRect[]) {
      layouts.set(partId, { view, rects });
      watchers.forEach((watch) => watch());
    },
    dropLayout(partId: string) {
      if (layouts.delete(partId)) watchers.forEach((watch) => watch());
    },
    watchPlaces(watch: () => void) {
      watchers.add(watch);
      return () => { watchers.delete(watch); };
    },
    scrolled() {
      if (layouts.size > 0) watchers.forEach((watch) => watch());
    },
    anyDrawn: () => layouts.size > 0,
    async markAt(point: Point): Promise<{ id: string; bounds: Bounds } | null> {
      const rects = (await placed()).filter((rect) => rect.id !== FLASH);
      const hit = rects.find((rect) => contains(rect.bounds, point));
      const bounds = hit && union(rects.filter((rect) => rect.id === hit.id).map((rect) => rect.bounds));
      return hit && bounds ? { id: hit.id, bounds } : null;
    },
    boundsOf,
    async measureFlash(): Promise<PageSpan | null> {
      const bounds = await boundsOf(FLASH);
      return bounds && { top: bounds.origin.y, height: bounds.size.height };
    },
    partOf: (quote: Quote) => untracked(() => pieces(read(quote.messageId), quote)[0]?.partId ?? null),
    capture(messageId: string, copied: string, from: CopiedPlace, to: CopiedPlace): ChatQuoteAnchor | null {
      const { text, parts } = read(messageId);
      const placeOf = ({ partId, offset }: CopiedPlace) => {
        const part = parts.find((candidate) => candidate.partId === partId);
        return part ? part.start + shownPlace(part.shown, offset) : null;
      };
      const one = placeOf(from);
      const other = placeOf(to);
      if (one === null || other === null) return null;
      const start = Math.min(one, other);
      const end = Math.max(one, other);
      const span = findCopied(text, copied, start) ?? { start, end };
      if (start < span.start && !text.slice(start, span.start).trim()) span.start = start;
      if (end > span.end && !text.slice(span.end, end).trim()) span.end = end;
      const quoted = text.slice(span.start, span.end);
      if (!quoted.trim()) return null;
      return {
        text: quoted,
        prefix: text.slice(Math.max(0, span.start - CHAT_QUOTE_CONTEXT_LENGTH), span.start),
        suffix: text.slice(span.end, span.end + CHAT_QUOTE_CONTEXT_LENGTH),
        start: span.start,
      };
    },
  };
}

export type TranscriptQuotes = ReturnType<typeof createTranscriptQuotes>;
