import { signal, untracked } from "nsh";

import type { MatchPlace } from "@/components/chat/search/searchMatchNavigation";

export type SearchHighlights = {
  messageIds: readonly string[];
  terms: readonly string[];
  current: { part: string | null; order: number } | null;
};

export type PartSearch = { terms: string[]; current: number | null };
export type PartMatch = { partId: string; order: number };
export type PageSpan = { top: number; height: number };

type MatchLayout = { partId: () => string; order: number; measure: () => Promise<PageSpan | null> };
type Shown = { messages: ReadonlySet<string>; terms: string[]; current: SearchHighlights["current"] };

export type PartSearchStore = {
  partSearch: (partId: string) => PartSearch | null;
  reportLayout: (layout: MatchLayout) => void;
};

export function placeMatch(matches: readonly PartMatch[], place: MatchPlace): PartMatch | null {
  if (matches.length === 0) return null;
  const clamped = (at: number) => matches[Math.min(Math.max(at, 0), matches.length - 1)];
  if (place.kind === "last") return clamped(matches.length - 1);
  if (place.kind === "index") return clamped(place.index);
  const from = place.kind === "shown" ? place.locator : place.from;
  const at = matches.findIndex((match) => match.partId === from.part && match.order === from.order);
  if (at < 0) return clamped(place.index);
  return clamped(place.kind === "next" ? at + 1 : place.kind === "previous" ? at - 1 : at);
}

export function createTranscriptSearch(lookup: {
  ownerOfPart: (partId: string) => string | undefined;
  textPartsOf: (messageId: string) => readonly string[];
  countMatches: (partId: string, terms: string[]) => number;
}) {
  const shown = signal<Shown | null>(null);
  let layout: MatchLayout | null = null;

  return {
    paint({ messageIds, terms, current }: SearchHighlights) {
      shown.set(messageIds.length === 0 || terms.length === 0 ? null : { messages: new Set(messageIds), terms: [...terms], current });
    },
    partSearch(partId: string): PartSearch | null {
      const search = shown();
      const messageId = lookup.ownerOfPart(partId);
      if (!search || messageId === undefined || !search.messages.has(messageId)) return null;
      return { terms: search.terms, current: search.current?.part === partId ? search.current.order : null };
    },
    place(messageId: string, terms: readonly string[], place: MatchPlace): PartMatch | null {
      const matches = lookup.textPartsOf(messageId).flatMap((partId) =>
        Array.from({ length: lookup.countMatches(partId, [...terms]) }, (_, order) => ({ partId, order })));
      return placeMatch(matches, place);
    },
    reportLayout(next: MatchLayout) {
      layout = next;
    },
    measureMatch(match: PartMatch): Promise<PageSpan | null> {
      const current = untracked(shown)?.current;
      const drawn = current?.part === match.partId && current.order === match.order
        && layout?.order === match.order && untracked(layout.partId) === match.partId;
      return drawn && layout ? layout.measure() : Promise.resolve(null);
    },
  };
}
