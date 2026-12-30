import { getLanguageFromExtension, isVideoFile } from '@/lib/toolHelpers';
import { attachmentBasename } from '@/lib/attachmentIdentity';
import { findAttachmentCitationRanges, findLocalFileLinks } from '@/components/chat/attachmentCitations';
import { isPathNoteDataUrl, withRestoredPathNoteMarker } from '@/sync/attachment-files';
import { isVSCodeRuntime } from '@/lib/desktop';
import { normalizeDroppedPath } from '@/components/chat/composer/attachments/filePaths';
import type { PopupVideoSource, ToolPopupContent } from '@/components/chat/message/types';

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

type AttachmentFile = { mime?: string; url?: string; filename?: string; inlineImage?: Blob; file?: File; size?: number; localPath?: string };

const isFileUrl = (url: string): boolean => url.toLowerCase().startsWith('file://');

export function attachmentVideoSource({ mime, url, filename, file, localPath }: AttachmentFile): PopupVideoSource | null {
    const video = mime?.startsWith('video/');
    if (video && file instanceof File && file.size) return { file };
    if (!url) return null;
    if (video && /^(?:data:video\/[\w.+-]+[;,]|blob:)/i.test(url)) return { url };
    if (!filename || !isVideoFile(filename)) return null;
    let path: string | undefined;
    let diskNote = false;
    if (isFileUrl(url)) {
        path = normalizeDroppedPath(url);
    } else if (mime === 'text/plain' && url.length < 65536 && isPathNoteDataUrl(withRestoredPathNoteMarker(url))) {
        const note = decodeDataUrlText(url);
        if (note?.startsWith('File saved on disk: [')) {
            const link = findLocalFileLinks(note)[0];
            if (link?.start === 'File saved on disk: '.length && link.name === attachmentBasename(filename)) path = link.path;
        } else {
            path = note?.match(/^File on disk: (.+?) (?:\([^()\n]*\) *)+\. Its content is not in this message\./)?.[1];
            diskNote = true;
        }
    }
    if (!path || !/^(?:\/(?!\/)|[a-z]:[\\/])/i.test(path) || !isVideoFile(path)) return null;
    if (/(?:^|[\\/])\.\.?(?:[\\/]|$)|[\r\n\0]/.test(path)) return null;
    if (!diskNote) return { path };
    return { path, reference: file instanceof File && file.size > 0 && localPath === path ? 'desktop' : 'disk' };
}

export type AttachmentOpenTarget =
    | { kind: 'external'; url: string }
    | { kind: 'popup'; popup: ToolPopupContent }
    | { kind: 'file'; path: string };

const isGalleryImage = (part: AttachmentFile): part is AttachmentFile & { url: string } => (
    Boolean(part.url && part.mime?.startsWith('image/') && !isFileUrl(part.url))
);

const imageGalleryOf = (files: readonly AttachmentFile[]) => files.filter(isGalleryImage).map((part) => (
    { url: part.url, blob: part.inlineImage, mimeType: part.mime, filename: attachmentDisplayName(part.filename) }
));

const galleryIndexOf = (file: AttachmentFile, files: readonly AttachmentFile[]): number => {
    const position = files.indexOf(file);
    if (position >= 0 && isGalleryImage(file)) return files.slice(0, position).filter(isGalleryImage).length;
    return Math.max(0, imageGalleryOf(files).findIndex((entry) => entry.url === file.url));
};

export const resolveAttachmentOpenTarget = (
    file: AttachmentFile | undefined,
    files: readonly AttachmentFile[],
): AttachmentOpenTarget | null => {
    if (!file) return null;
    const video = attachmentVideoSource(file);
    if (video) return { kind: 'popup', popup: {
        open: true, title: attachmentDisplayName(file.filename), content: '', video,
        videoSize: 'file' in video ? video.file.size : file.size,
    } };
    if (!file.url) return null;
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
                    index: galleryIndexOf(file, files),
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

export function onlyAttachmentCitations(texts: readonly string[], files: readonly AttachmentFile[]): boolean {
    if (!texts.length || !files.length) return false;
    const names = files.flatMap(file => file.filename && (file.url || file.mime) ? [attachmentBasename(file.filename)] : []);
    return texts.every(text => {
        let cursor = 0;
        for (const { start, end } of findAttachmentCitationRanges(text, names)) {
            if (text.slice(cursor, start).trim()) return false;
            cursor = end;
        }
        return cursor > 0 && !text.slice(cursor).trim();
    });
}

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

export const attachmentCitationsOutsideCode = (
    text: string, filenames: string[], code: ReadonlyArray<readonly [number, number]>,
): Map<string, boolean[]> => {
    const citations = new Map<string, boolean[]>();
    let codeIndex = 0;
    for (const { start, end } of findAttachmentCitationRanges(text, filenames)) {
        while (codeIndex < code.length && code[codeIndex][1] <= start) codeIndex++;
        const name = filenameKey(text.slice(start + 1, end - 1));
        const outsideCode = codeIndex === code.length || end <= code[codeIndex][0];
        const occurrences = citations.get(name);
        if (occurrences) occurrences.push(outsideCode);
        else citations.set(name, [outsideCode]);
    }
    return citations;
};
