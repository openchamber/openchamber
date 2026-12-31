
import type { ReferenceLinkTarget } from '@/components/references/resolveComposerReferences';
import { referenceLinkChip as presentReferenceLinkChip } from '@/lib/messages/referenceLinkChip';
import type { RepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import type { TrackerUrlMatcher } from '@/lib/trackers/matchTrackerUrl';
import type { QueuedContextPart } from '@/stores/messageQueueStore';

import { composerReferenceKey, withReferenceSourceLinks, type ComposerReference } from './composerReferences';

const WEB_LINK = /https?:\/\/[^\s<>()"'`]+/gi;

type WebLinkRange = { start: number; end: number; link: string };

export const findWebLinks = (text: string, pageLinks: readonly string[] = []): WebLinkRange[] => {
    if (!text.includes('http')) return [];
    const found: WebLinkRange[] = [];
    const scanner = new RegExp(WEB_LINK);
    for (let match = scanner.exec(text); match; match = scanner.exec(text)) {
        const start = match.index;
        const page = pageLinks.find((url) => text.startsWith(url, start));
        const link = page ?? match[0].replace(/[.,;:!?*_~]+$/, '');
        const end = start + link.length;
        found.push({ start, end, link });
        if (page) scanner.lastIndex = end;
    }
    return found;
};

const referenceLinkTarget = (link: string, urls: RepositoryUrlMatcher, trackerUrls: TrackerUrlMatcher): ReferenceLinkTarget | null => {
    const tracked = trackerUrls(link);
    if (tracked) return { source: 'tracker', provider: tracked.provider, identifier: tracked.identifier, instance: tracked.instance };
    const resolver = urls.resolverFor?.(link);
    if (resolver) return { source: 'repository-url', ...resolver };
    const item = urls.match(link);
    if (!item || item.kind === 'discussion') return null;
    return { source: 'repository', provider: item.provider, instance: item.instance, owner: item.owner, repo: item.repo, kind: item.kind, number: item.number };
};

export const findReferenceLinks = (
    text: string,
    urls: RepositoryUrlMatcher,
    trackerUrls: TrackerUrlMatcher,
): Array<{ link: string; target: ReferenceLinkTarget }> => {
    const seen = new Set<string>();
    return findWebLinks(text).flatMap(({ link }) => {
        if (seen.has(link)) return [];
        seen.add(link);
        const target = referenceLinkTarget(link, urls, trackerUrls);
        return target ? [{ link, target }] : [];
    });
};

export const referenceLinksInText = (text: string, read: ReadonlyMap<string, ComposerReference>): ComposerReference[] => {
    if (read.size === 0) return [];
    const references = new Map<string, ComposerReference>();
    for (const { link } of findWebLinks(text)) {
        const reference = read.get(link);
        if (!reference) continue;
        const key = composerReferenceKey(reference);
        references.set(key, withReferenceSourceLinks(references.get(key) ?? reference, [link]));
    }
    return [...references.values()];
};

export const withReferencesFromText = (
    chips: readonly ComposerReference[],
    fromText: readonly ComposerReference[],
): ComposerReference[] => {
    const chipKeys = new Set(chips.map(composerReferenceKey));
    const textByKey = new Map(fromText.map((reference) => [composerReferenceKey(reference), reference]));
    return [
        ...chips.map((reference) => {
            const linked = textByKey.get(composerReferenceKey(reference));
            return linked ? withReferenceSourceLinks(reference, referenceTextLinks(linked)) : reference;
        }),
        ...fromText.filter((reference) => !chipKeys.has(composerReferenceKey(reference))),
    ];
};

export const referenceLinkChip = (reference: ComposerReference, urls: RepositoryUrlMatcher) => {
    if (reference.kind === 'shared-page') {
        const title = reference.title ?? reference.host;
        return { label: title, title, iconHref: '#oc-pages' };
    }
    const { label, title, icon } = presentReferenceLinkChip(reference, urls.descriptorOf);
    return reference.kind === 'change-request'
        ? { label, title, iconHref: `#oc-${icon}`, openUrl: reference.url }
        : { label, title, iconHref: `#oc-${icon}` };
};

export const referenceTextLink = (reference: ComposerReference): string => {
    if (reference.kind !== 'shared-page') return reference.url;
    return reference.link ?? `https://${reference.host}/p/${reference.receivedId ?? reference.shareKey.slice(reference.shareKey.lastIndexOf('/') + 1)}`;
};

export const referenceTextLinks = (reference: ComposerReference): string[] => [
    referenceTextLink(reference),
    ...(reference.kind === 'change-request' ? reference.sourceLinks ?? [] : []),
];

export const sharedPageLinks = (references: readonly ComposerReference[]) =>
    references.flatMap((reference) => reference.kind === 'shared-page' ? [referenceTextLink(reference)] : []);

export const withoutReferenceSourceLinks = (
    references: readonly ComposerReference[],
    links: ReadonlySet<string>,
    text: string,
): readonly ComposerReference[] => {
    let changed = false;
    const next = references.flatMap((reference) => {
        if (reference.kind !== 'change-request' || !reference.sourceLinks?.some((link) => links.has(link))) return [reference];
        changed = true;
        const sourceLinks = reference.sourceLinks.filter((link) => !links.has(link));
        const updated: ComposerReference = { ...reference, sourceLinks };
        if (sourceLinks.length === 0) delete updated.sourceLinks;
        return referencesLinkedIn(text, [updated]).length > 0 ? [updated] : [];
    });
    return changed ? next : references;
};

export const referencesLinkedIn = (text: string, references: readonly ComposerReference[]): ComposerReference[] => {
    if (references.length === 0) return [];
    const links = new Set(findWebLinks(text, sharedPageLinks(references)).map(({ link }) => link));
    return references.filter((reference) => referenceTextLinks(reference).some((link) => links.has(link)));
};

export const withMissingReferenceLinks = (text: string, references: readonly ComposerReference[]): string => {
    const links = new Set(findWebLinks(text, sharedPageLinks(references)).map(({ link }) => link));
    const missing = references.filter((reference) => !referenceTextLinks(reference).some((link) => links.has(link)));
    if (missing.length === 0) return text;
    const head = text.replace(/\s+$/, '');
    const appended = Array.from(new Set(missing.map(referenceTextLink))).join(' ');
    const separator = missing.at(-1)?.kind === 'shared-page' ? '' : ' ';
    return `${head ? `${head} ` : ''}${appended}${separator}`;
};

export const markSharedPages = (references: readonly ComposerReference[]): ComposerReference[] =>
    references.map((reference) => reference.kind === 'shared-page'
        ? { ...reference, marker: `[Page ${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0')}]` }
        : reference);

const replaceSharedPageLinks = (text: string, references: readonly ComposerReference[], mode: 'preview' | 'send'): string => {
    const markers = new Map<string, string>();
    for (const reference of references) {
        if (reference.kind !== 'shared-page') continue;
        const label = mode === 'preview' ? reference.title || reference.host : reference.marker;
        if (label) markers.set(referenceTextLink(reference), label);
    }
    if (!markers.size) return text;
    let result = '';
    let cursor = 0;
    for (const range of findWebLinks(text, [...markers.keys()])) {
        const marker = markers.get(range.link);
        if (!marker) continue;
        result += text.slice(cursor, range.start) + marker;
        cursor = range.end;
    }
    return result + text.slice(cursor);
};

export const withSharedPageMarkers = (text: string, references: readonly ComposerReference[]) =>
    replaceSharedPageLinks(text, references, 'send');

export const withSharedPageTitles = (text: string, references: readonly ComposerReference[]) =>
    replaceSharedPageLinks(text, references, 'preview');

export const restoreSharedPageLinks = (text: string, context: readonly QueuedContextPart[] = []): string => {
    for (const part of context) {
        if (part.kind !== 'context') continue;
        const page = part.metadata.openchamberContext;
        if (page.kind !== 'shared-page' || !page.marker) continue;
        const link = referenceTextLink({ ...page, shareKey: page.receivedId ?? page.host, contextText: part.text });
        text = text.replaceAll(page.marker, () => link);
    }
    return text;
};
