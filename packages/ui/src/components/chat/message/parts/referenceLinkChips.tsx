import React from 'react';

import { isSameRepositoryItemLink } from '@/components/sourceBoard/openTrackerItem';
import type { Part } from '@/lib/opencode/model';
import { readContextPart, type ContextPartPayload } from '@/lib/messages/contextParts';
import { ReceivedPagePill } from '../../sharePages/received/ReceivedPagePill';
import { referenceLinkChip, type ReferenceLinkChip } from '@/lib/messages/referenceLinkChip';
import { useRepositoryUrlMatcher, type RepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { useTrackerUrlMatcher, type TrackerUrlMatcher } from '@/lib/trackers/matchTrackerUrl';
import { findWebLinks } from '../../composer/referenceLinks';
import { linkedItemOfDisplayPart, type InlineLinkedItem } from '../normalizeUserDisplayParts';
import type { InlineTextNode } from './attachmentCitationChips';
import { ReferenceLinkChipButton } from './ReferenceLinkChipButton';
import { literalSourceRanges } from './userTextPartContent';

type InlineReferenceLink = { chip: ReferenceLinkChip; url: string; part: Part }
    | { page: Extract<ContextPartPayload, { kind: 'shared-page' }>; part: Part };

export type ReferenceLinkChips = ReadonlyMap<string, InlineReferenceLink>;

const NO_CHIPS: ReferenceLinkChips = new Map();

const withoutCode = (text: string): string => text
    .replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, ' ')
    .replace(/^(?: {4}|\t).*$/gm, ' ')
    .replace(/(`+)[\s\S]*?\1/g, ' ');

const namesItem = (link: string, item: InlineLinkedItem, urls: RepositoryUrlMatcher, trackerUrls: TrackerUrlMatcher): boolean => {
    const tracked = trackerUrls(link);
    if (tracked) {
        return item.kind === 'tracker-item'
            && item.provider === tracked.provider
            && item.identifier.toUpperCase() === tracked.identifier.toUpperCase();
    }
    return item.kind !== 'tracker-item' && isSameRepositoryItemLink(link, item.url, urls);
};

export function referenceLinkChipsOf(
    texts: readonly string[],
    parts: readonly Part[],
    urls: RepositoryUrlMatcher,
    trackerUrls: TrackerUrlMatcher,
): ReferenceLinkChips {
    const items = parts.flatMap((part) => {
        const item = linkedItemOfDisplayPart(part);
        return item ? [{ item, part }] : [];
    });
    let chips: Map<string, InlineReferenceLink> | null = null;
    for (const part of parts) {
        const page = readContextPart(part);
        if (page?.kind !== 'shared-page' || !page.marker) continue;
        const marker = page.marker;
        if (!texts.some((text) => text.includes(marker))) continue;
        chips ??= new Map();
        chips.set(pageHref(marker), { page, part });
    }
    if (items.length === 0) return chips ?? NO_CHIPS;
    for (const text of texts) {
        for (const { link } of findWebLinks(withoutCode(text))) {
            if (chips?.has(link)) continue;
            const linked = items.find(({ item }) => item.kind === 'change-request' && item.sourceLinks?.includes(link))
                ?? items.find(({ item }) => namesItem(link, item, urls, trackerUrls));
            if (!linked) continue;
            chips ??= new Map();
            chips.set(link, { chip: referenceLinkChip(linked.item, urls.descriptorOf), url: linked.item.url, part: linked.part });
        }
    }
    return chips ?? NO_CHIPS;
}

export function useReferenceLinkChips(texts: readonly string[], parts: readonly Part[]): ReferenceLinkChips {
    const urls = useRepositoryUrlMatcher();
    const trackerUrls = useTrackerUrlMatcher();
    return React.useMemo(() => referenceLinkChipsOf(texts, parts, urls, trackerUrls), [parts, texts, trackerUrls, urls]);
}

export const ReferenceLinkChipsContext = React.createContext<ReferenceLinkChips>(NO_CHIPS);

const pageHref = (marker: string) => `#openchamber-page:${marker.slice(6, -1)}`;
const PAGE_MARKER = /\[Page [0-9a-f]{8}\]/g;

export const hasLiteralPage = (text: string, references: ReferenceLinkChips): boolean =>
    references.size > 0 && text.includes('[Page ') && literalSourceRanges(text).some(([start, end]) =>
        Array.from(text.slice(start, end).matchAll(PAGE_MARKER)).some(([marker]) => references.has(pageHref(marker))));

export function inlineReferenceRanges(text: string) {
    const ranges = findWebLinks(text);
    if (!text.includes('[Page ')) return ranges;
    for (const match of text.matchAll(PAGE_MARKER)) {
        ranges.push({ start: match.index, end: match.index + match[0].length, link: pageHref(match[0]) });
    }
    return ranges.sort((a, b) => a.start - b.start);
}

export function pageMarkdown(text: string, chips: ReferenceLinkChips): string {
    if (!chips.size || !text.includes('[Page ')) return text;
    return text.replace(PAGE_MARKER, (marker) => {
        const href = pageHref(marker);
        return chips.has(href) ? `${marker}(${href})` : marker;
    });
}

export function withReferenceLinkChips(text: string, chips: ReferenceLinkChips, keyPrefix: string): InlineTextNode[] {
    if (chips.size === 0) return [text];
    const nodes: InlineTextNode[] = [];
    let cursor = 0;
    for (const range of inlineReferenceRanges(text)) {
        const linked = chips.get(range.link);
        if (!linked) continue;
        if (range.start > cursor) nodes.push(text.slice(cursor, range.start));
        const key = `${keyPrefix}-${range.start}`;
        nodes.push('page' in linked
            ? <ReceivedPagePill key={key} payload={linked.page} />
            : <ReferenceLinkChipButton key={key} chip={linked.chip} url={linked.url} />);
        cursor = range.end;
    }
    if (cursor === 0) return [text];
    if (cursor < text.length) nodes.push(text.slice(cursor));
    return nodes;
}
