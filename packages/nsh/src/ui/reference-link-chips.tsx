import { context } from "nsh";

import { findWebLinks } from "@/components/chat/composer/referenceLinks";
import type { InlineLinkedItem } from "@/components/chat/message/normalizeUserDisplayParts";
import { referenceLinkChip, type ReferenceLinkChip } from "@/lib/messages/referenceLinkChip";
import type { Part } from "@/lib/opencode/model";
import type { RepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import type { TrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";

import type { InlineTextNode } from "./attachment-citation-chips";
import { ReferenceLinkChipButton } from "./reference-link-chip-button";

type InlineReferenceLink = { chip: ReferenceLinkChip; url: string; part: Part };

export type ReferenceLinkChips = ReadonlyMap<string, InlineReferenceLink>;

export type ReferenceLinkSources = {
  linkedItemOf: (part: Part) => InlineLinkedItem | null;
  isSameRepositoryItemLink: (link: string, itemUrl: string, urls: RepositoryUrlMatcher) => boolean;
};

const NO_CHIPS: ReferenceLinkChips = new Map();

const withoutCode = (text: string): string => text
  .replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, " ")
  .replace(/^(?: {4}|\t).*$/gm, " ")
  .replace(/(`+)[\s\S]*?\1/g, " ");

const namesItem = (
  link: string,
  item: InlineLinkedItem,
  urls: RepositoryUrlMatcher,
  trackerUrls: TrackerUrlMatcher,
  sources: ReferenceLinkSources,
): boolean => {
  const tracked = trackerUrls(link);
  if (tracked) {
    return item.kind === "tracker-item"
      && item.provider === tracked.provider
      && item.identifier.toUpperCase() === tracked.identifier.toUpperCase();
  }
  return item.kind !== "tracker-item" && sources.isSameRepositoryItemLink(link, item.url, urls);
};

export function referenceLinkChipsOf(
  texts: readonly string[],
  parts: readonly Part[],
  urls: RepositoryUrlMatcher,
  trackerUrls: TrackerUrlMatcher,
  sources?: ReferenceLinkSources,
): ReferenceLinkChips {
  if (!sources) return NO_CHIPS;
  const items = parts.flatMap((part) => {
    const item = sources.linkedItemOf(part);
    return item ? [{ item, part }] : [];
  });
  if (items.length === 0) return NO_CHIPS;
  let chips: Map<string, InlineReferenceLink> | null = null;
  for (const text of texts) {
    for (const { link } of findWebLinks(withoutCode(text))) {
      if (chips?.has(link)) continue;
      const linked = items.find(({ item }) => item.kind === "change-request" && item.sourceLinks?.includes(link))
        ?? items.find(({ item }) => namesItem(link, item, urls, trackerUrls, sources));
      if (!linked) continue;
      chips ??= new Map();
      chips.set(link, { chip: referenceLinkChip(linked.item, urls.descriptorOf), url: linked.item.url, part: linked.part });
    }
  }
  return chips ?? NO_CHIPS;
}

export function useReferenceLinkChips(
  texts: readonly string[],
  parts: readonly Part[],
  matchers?: { urls: RepositoryUrlMatcher; trackerUrls: TrackerUrlMatcher; sources: ReferenceLinkSources },
): ReferenceLinkChips {
  if (!matchers) return NO_CHIPS;
  return referenceLinkChipsOf(texts, parts, matchers.urls, matchers.trackerUrls, matchers.sources);
}

export const ReferenceLinkChipsContext = context<ReferenceLinkChips>(NO_CHIPS);

export function withReferenceLinkChips(text: string, chips: ReferenceLinkChips, keyPrefix: string): InlineTextNode[] {
  if (chips.size === 0) return [text];
  const nodes: InlineTextNode[] = [];
  let cursor = 0;
  for (const range of findWebLinks(text)) {
    const linked = chips.get(range.link);
    if (!linked) continue;
    if (range.start > cursor) nodes.push(text.slice(cursor, range.start));
    nodes.push(() => <ReferenceLinkChipButton testID={`${keyPrefix}-${range.start}`} chip={linked.chip} url={linked.url} />);
    cursor = range.end;
  }
  if (cursor === 0) return [text];
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}
