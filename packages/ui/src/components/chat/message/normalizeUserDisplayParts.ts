
import type { FilePart, Part, TextPart } from '@/lib/opencode/model';
import { readContextPart, type ContextPartPayload } from '@/lib/messages/contextParts';
import { formatChangeRequestLabel } from '@/lib/source-control/providers/terminology';
import type { SourceControlDescriptorOf } from '@/lib/source-control/providers/registry';
import { decodeDataUrlText, repositoryIssueLinkMime, trackerItemLinkMime } from '@/lib/messages/attachmentPreview';
import { attachmentBasename } from '@/lib/attachmentIdentity';
import { isPathNoteDataUrl, savedFileNoteName, withRestoredPathNoteMarker } from '@/sync/attachment-files';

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

const savedCopyNotes = (parts: Part[]): Set<Part> => {
    const notes = parts.filter((part): part is FilePart => isNote(part));
    if (notes.length === 0) return new Set();
    const carried = new Set(parts.flatMap((part) => (
        part.type === 'file' && part.filename && !isNote(part) ? [attachmentBasename(part.filename)] : []
    )));
    return new Set(notes.filter((note) => {
        const name = attachmentBasename(note.filename ?? '');
        if (!carried.has(name)) return false;
        const text = decodeDataUrlText(note.url);
        return text !== null && savedFileNoteName(text) === name;
    }));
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
    const copyNotes = savedCopyNotes(parts);
    return parts
        .filter((part) => !copyNotes.has(part) && !(part.type === 'file' && repeatsCodeComment(part.url, comments)))
        .map((part) => (part.type === 'text' ? linkAttachmentPart(part, descriptorOf) ?? part : part));
};
