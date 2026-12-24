
import type { FilePart, Part, TextPart } from '@/lib/opencode/model';
import { readContextPart, type ContextPartPayload } from '@/lib/messages/contextParts';
import { formatChangeRequestLabel } from '@/lib/source-control/providers/terminology';
import type { SourceControlDescriptorOf } from '@/lib/source-control/providers/registry';
import { repositoryIssueLinkMime, trackerItemLinkMime } from '@/lib/messages/attachmentPreview';
import { attachmentBasename } from '@/lib/attachmentIdentity';
import { attachmentByteSize, fileUrlPath, isPathNoteDataUrl, pathNoteByteSize, pathNoteText, savedFileNoteName, savedFileNotePath, withRestoredPathNoteMarker } from '@/sync/attachment-files';

const LEGACY_ISSUE_PROVIDER = 'github';

type CodeComment = Extract<ContextPartPayload, { kind: 'code-comment' }>;

const repeatsCodeComment = (url: string, comments: readonly CodeComment[]): boolean => {
    if (comments.length === 0) return false;
    const range = url.match(/[?&]start=(\d+)&end=(\d+)/);
    if (!range) return false;
    const encodedPath = url.replace(/^file:\/\//, '').split('?')[0];
    let path = encodedPath;
    try {
        path = decodeURIComponent(encodedPath);
    } catch {
        // Keep the encoded path; malformed URLs must not break rendering.
    }
    path = path.replace(/\\/g, '/');
    return comments.some((comment) => {
        const commentPath = comment.fileLabel.replace(/\\/g, '/');
        return comment.startLine === Number(range[1])
            && comment.endLine === Number(range[2])
            && (path === commentPath || path.endsWith(`/${commentPath}`));
    });
};

const isNote = (part: Part): boolean => {
    return part.type === 'file' && Boolean(part.filename) && (part.mime?.startsWith('text/plain') ?? false)
        && isPathNoteDataUrl(withRestoredPathNoteMarker(part.url));
};

const savedCopyNotes = (parts: Part[]) => {
    const hidden = new Set<Part>();
    const sizes = new Map<string, number>();
    const notes = parts.filter((part): part is FilePart => isNote(part));
    if (notes.length === 0) return { hidden, sizes };
    const carried = new Set(parts.flatMap((part) => (
        part.type === 'file' && part.filename && !isNote(part) ? [attachmentBasename(part.filename)] : []
    )));
    for (const note of notes) {
        const name = attachmentBasename(note.filename ?? '');
        if (!carried.has(name)) continue;
        const text = pathNoteText(note.url);
        if (!text || savedFileNoteName(text) !== name) continue;
        hidden.add(note);
        const size = pathNoteByteSize(text);
        const path = savedFileNotePath(text);
        if (size !== undefined && path) sizes.set(path, size);
    }
    return { hidden, sizes };
};

export type InlineLinkedItem = Extract<ContextPartPayload, { kind: 'repository-issue' | 'repository-discussion' | 'change-request' | 'tracker-item' }>;

const linkedItems = new WeakMap<Part, InlineLinkedItem>();

export const linkedItemOfDisplayPart = (part: Part): InlineLinkedItem | null => linkedItems.get(part) ?? null;

const linkAttachmentPart = (part: TextPart, descriptorOf: SourceControlDescriptorOf): FilePart | null => {
    const payload = readContextPart(part);
    if (!payload) return null;
    const display = displayPartOf(part, payload, descriptorOf);
    if (display && (payload.kind === 'repository-issue' || payload.kind === 'repository-discussion' || payload.kind === 'change-request' || payload.kind === 'tracker-item')) {
        linkedItems.set(display, payload);
    }
    return display;
};

const displayPartOf = (part: TextPart, payload: ContextPartPayload, descriptorOf: SourceControlDescriptorOf): FilePart | null => {
    const identity = { id: part.id, sessionID: part.sessionID, messageID: part.messageID };

    switch (payload.kind) {
        case 'repository-issue':
            return {
                ...identity,
                type: 'file',
                mime: repositoryIssueLinkMime(payload.provider ?? LEGACY_ISSUE_PROVIDER),
                filename: `Issue #${payload.number}: ${payload.title}`,
                url: payload.url,
            };
        case 'repository-discussion':
            return {
                ...identity,
                type: 'file',
                mime: repositoryIssueLinkMime(payload.provider),
                filename: `Discussion #${payload.number}: ${payload.title}`,
                url: payload.url,
            };
        case 'change-request':
            return {
                ...identity,
                type: 'file',
                mime: 'application/vnd.github.pull-request-link',
                filename: `${formatChangeRequestLabel(descriptorOf(payload.provider), payload.number)}: ${payload.title}`,
                url: payload.url,
            };
        case 'tracker-item':
            return {
                ...identity,
                type: 'file',
                mime: trackerItemLinkMime(payload.provider),
                filename: `${payload.identifier}: ${payload.title}`,
                url: payload.url,
            };
        case 'guest-issue':
            return {
                ...identity,
                type: 'file',
                mime: 'application/vnd.openchamber.guest-issue-link',
                filename: payload.title === payload.id ? payload.id : `${payload.id}: ${payload.title}`,
                url: payload.url,
            };
        case 'guest-pr':
            return {
                ...identity,
                type: 'file',
                mime: 'application/vnd.openchamber.guest-pr-link',
                filename: `PR ${payload.id}: ${payload.title}`,
                url: payload.url,
            };
        default:
            return null;
    }
};

export const normalizeUserDisplayParts = (parts: Part[], descriptorOf: SourceControlDescriptorOf): Part[] => {
    const comments = parts.map(readContextPart).filter((payload) => payload?.kind === 'code-comment');
    const { hidden, sizes } = savedCopyNotes(parts);
    return parts
        .filter((part) => !hidden.has(part) && !(part.type === 'file' && repeatsCodeComment(part.url, comments)))
        .map((part) => {
            if (part.type === 'text') return linkAttachmentPart(part, descriptorOf) ?? part;
            if (part.type !== 'file') return part;
            const size = part.url.startsWith('file:') && part.filename
                ? sizes.get(fileUrlPath(part.url) ?? '')
                : part.mime?.startsWith('video/') || isNote(part) ? attachmentByteSize(part.url) : undefined;
            return size === undefined ? part : { ...part, size };
        });
};
