import { z } from 'zod';
import { getIssueLinkKind, resolveAttachmentOpenTarget } from '@/lib/messages/attachmentPreview';
import { isDrawioFile, isExcalidrawFile } from '@/lib/toolHelpers';
import type { ToolPopupContent } from './message/types';

type Attachment = { filename?: string; mime?: string; url?: string; source?: object; inlineImage?: Blob };
const fileSourceSchema = z.object({ type: z.literal('file'), path: z.string() });

export function attachmentTileName(file: Attachment): string {
    const issueTitle = getIssueLinkKind(file) !== null ? file.filename?.trim() : undefined;
    if (issueTitle) return issueTitle;
    const path = file.filename || file.url;
    if (!path) return 'Unnamed file';
    return path.replace(/\\/g, '/').split('/').pop() || path;
}

export function attachmentDiagramPath(file: Attachment): string | undefined {
    const source = file.source && fileSourceSchema.safeParse(file.source).data;
    const path = source?.path || file.url;
    return path && (isDrawioFile(path) || isExcalidrawFile(path)) ? path : undefined;
}

export function attachmentTilePopup(file: Attachment, filename: string): ToolPopupContent | undefined {
    if (!file.url) return undefined;
    const target = resolveAttachmentOpenTarget(file, [file]);
    if (target?.kind === 'popup' && !target.popup.image) return { ...target.popup, title: filename };
    return { open: true, title: filename, content: '', image: { url: file.url, blob: file.inlineImage, mimeType: file.mime, filename } };
}
