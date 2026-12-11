import { getLanguageFromExtension } from '@/lib/toolHelpers';
import { attachmentBasename } from '@/lib/attachmentIdentity';
import { findAttachmentCitationRanges } from '@/components/chat/attachmentCitations';
import { isVSCodeRuntime } from '@/lib/desktop';
import { normalizeDroppedPath } from '@/components/chat/composer/attachments/filePaths';
import type { ToolPopupContent } from '@/components/chat/message/types';

const TEXT_LIKE_MIME_PREFIXES = ['text/', 'application/json'];
const DIRECTORY_MIME = 'application/x-directory';
const REPOSITORY_ISSUE_LINK_MIME = 'application/vnd.openchamber.repository-issue-link';
const LEGACY_REPOSITORY_ISSUE_LINK_MIMES: ReadonlyMap<string, string> = new Map([
    ['application/vnd.github.issue-link', 'github'],
    ['application/vnd.openchamber.gitlab-issue-link', 'gitlab'],
]);
const CHANGE_REQUEST_LINK_MIME = 'application/vnd.github.pull-request-link';
const TRACKER_ITEM_LINK_MIME = 'application/vnd.openchamber.tracker-item-link';
const LEGACY_LINEAR_ISSUE_LINK_MIME = 'application/vnd.openchamber.linear-issue-link';
const GUEST_ISSUE_LINK_MIME = 'application/vnd.openchamber.guest-issue-link';
const GUEST_PR_LINK_MIME = 'application/vnd.openchamber.guest-pr-link';

export type IssueLinkKind = 'repository-issue' | 'change-request' | 'tracker-item' | 'guest-issue' | 'guest-pr';

export const repositoryIssueLinkMime = (provider: string): string => `${REPOSITORY_ISSUE_LINK_MIME}; provider=${provider}`;

export const trackerItemLinkMime = (provider: string): string => `${TRACKER_ITEM_LINK_MIME}; provider=${provider}`;

const providerParameterOf = (mime: string, base: string): string | null => {
    const [type, ...parameters] = mime.split(';').map((segment) => segment.trim());
    if (type.toLowerCase() !== base) return null;
    for (const parameter of parameters) {
        const [name, value] = parameter.split('=');
        if (name?.trim().toLowerCase() === 'provider' && value) return value.trim();
    }
    return '';
};

export const getRepositoryIssueLinkProvider = (file: { mime?: string }): string | null => {
    if (!file.mime) return null;
    const legacy = LEGACY_REPOSITORY_ISSUE_LINK_MIMES.get(file.mime);
    if (legacy) return legacy;
    return providerParameterOf(file.mime, REPOSITORY_ISSUE_LINK_MIME);
};

export const getTrackerItemLinkProvider = (file: { mime?: string }): string | null => {
    if (!file.mime) return null;
    if (file.mime === LEGACY_LINEAR_ISSUE_LINK_MIME) return 'linear';
    return providerParameterOf(file.mime, TRACKER_ITEM_LINK_MIME);
};

export const getIssueLinkKind = (file: { mime?: string }): IssueLinkKind | null => {
    if (getRepositoryIssueLinkProvider(file) !== null) return 'repository-issue';
    if (file.mime === CHANGE_REQUEST_LINK_MIME) return 'change-request';
    if (getTrackerItemLinkProvider(file) !== null) return 'tracker-item';
    if (file.mime === GUEST_ISSUE_LINK_MIME) return 'guest-issue';
    if (file.mime === GUEST_PR_LINK_MIME) return 'guest-pr';
    return null;
};

export const isTextLikeFile = (file: { mime?: string }): boolean => {
    const mime = file.mime;
    return mime !== undefined && TEXT_LIKE_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix));
};

export const decodeDataUrlText = (url: string): string | null => {
    const match = /^data:[^,]*;base64,(.+)$/.exec(url);
    if (!match) return null;
    try {
        const bytes = Uint8Array.from(atob(match[1]), (char) => char.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    } catch {
        return null;
    }
};

const attachmentDisplayName = (filename: string | undefined): string => {
    if (!filename) return 'file';
    return attachmentBasename(filename);
};

type AttachmentFile = { mime?: string; url?: string; filename?: string; inlineImage?: Blob };

const isFileUrl = (url: string): boolean => url.toLowerCase().startsWith('file://');

export type AttachmentOpenTarget =
    | { kind: 'external'; url: string }
    | { kind: 'popup'; popup: ToolPopupContent }
    | { kind: 'file'; path: string };

const imageGalleryOf = (files: readonly AttachmentFile[]) => files.flatMap((part) => (
    part.url && part.mime?.startsWith('image/') && !isFileUrl(part.url)
        ? [{ url: part.url, blob: part.inlineImage, mimeType: part.mime, filename: attachmentDisplayName(part.filename) }]
        : []
));

export const resolveAttachmentOpenTarget = (
    file: AttachmentFile | undefined,
    files: readonly AttachmentFile[],
): AttachmentOpenTarget | null => {
    if (!file?.url) return null;
    if (getIssueLinkKind(file) !== null) return { kind: 'external', url: file.url };

    if (isFileUrl(file.url)) {
        if (file.mime === DIRECTORY_MIME) return null;
        const path = normalizeDroppedPath(file.url);
        return path && !isFileUrl(path) ? { kind: 'file', path } : null;
    }

    const filename = attachmentDisplayName(file.filename);
    const mime = file.mime ?? '';
    if (mime.startsWith('image/')) {
        const gallery = imageGalleryOf(files);
        return {
            kind: 'popup',
            popup: {
                open: true,
                title: filename,
                content: '',
                metadata: { tool: 'image-preview', filename, mime },
                image: {
                    url: file.url,
                    blob: file.inlineImage,
                    mimeType: mime,
                    filename,
                    gallery,
                    index: Math.max(0, gallery.findIndex((entry) => entry.url === file.url)),
                },
            },
        };
    }

    if (mime === 'application/pdf') {
        if (!file.url.startsWith('data:') || isVSCodeRuntime()) return null;
        return {
            kind: 'popup',
            popup: { open: true, title: filename, content: '', document: { url: file.url, filename } },
        };
    }

    if (!isTextLikeFile(file)) return null;
    const text = decodeDataUrlText(file.url);
    if (text === null) return null;
    return {
        kind: 'popup',
        popup: {
            open: true,
            title: filename,
            content: text,
            language: getLanguageFromExtension(filename) || undefined,
        },
    };
};

const filenameKey = (filename: string): string => attachmentBasename(filename).trim().toLowerCase();

export const findAttachmentPart = <T extends AttachmentFile>(
    filename: string | null | undefined,
    files: readonly T[],
): T | undefined => {
    const wanted = filenameKey(filename ?? '');
    if (!wanted) return undefined;
    return files.find((file) => file.filename !== undefined && filenameKey(file.filename) === wanted);
};

export const collectOpenableAttachmentNames = (files: readonly AttachmentFile[]): ReadonlySet<string> => new Set(
    files.flatMap((file) => (
        file.filename && resolveAttachmentOpenTarget(file, files) !== null ? [filenameKey(file.filename)] : []
    )),
);

export const isOpenableAttachmentName = (openable: ReadonlySet<string>, filename: string): boolean => (
    openable.has(filenameKey(filename))
);

// Markdown draws no chip inside code. Dropping too much here only keeps a tile.
const CODE_PATTERN = /(?:```|~~~)[\s\S]*?(?:```|~~~|(?![\s\S]))|(`+)[\s\S]*?\1|^(?: {4}|\t).*$/gm;

/** Leaves out the files the message text already shows as a chip that opens them. Images keep their thumbnail. */
export const withoutCitedAttachmentTiles = <T extends AttachmentFile & { type: string }>(
    parts: readonly T[],
    texts: readonly string[],
): T[] => {
    const files = parts.filter((part) => part.type === 'file' && Boolean(part.url));
    const prose = texts.map((text) => text.replace(CODE_PATTERN, ' '));
    return parts.filter((part) => {
        const { filename } = part;
        if (part.type !== 'file' || !filename || part.mime?.startsWith('image/')) return true;
        if (getIssueLinkKind(part) !== null || resolveAttachmentOpenTarget(part, files) === null) return true;
        // A chip opens the first file of its name, so a later one is only reachable from its tile.
        if (findAttachmentPart(filename, files) !== part) return true;
        const name = attachmentBasename(filename);
        return !prose.some((text) => findAttachmentCitationRanges(text, [name]).length > 0);
    });
};
