import { z } from 'zod';
export interface QueuedAttachment {
    id: string;
    filename: string;
    mimeType: string;
    size: number;
    source: 'local' | 'server' | 'vscode';
    serverPath?: string;
    agentPath?: string;
    dataUrl: string;
    original?: {
        mimeType: string;
        dataUrl: string;
        saveOnSend?: true;
    };
}
export type PublicQueuedAttachment = Omit<QueuedAttachment, 'dataUrl' | 'original'>;
export declare const parseAttachment: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => QueuedAttachment | null;
export declare const toPublicAttachment: ({ dataUrl: _dataUrl, original: _original, ...attachment }: QueuedAttachment) => PublicQueuedAttachment;
export declare const attachmentWireName: ({ filename, agentPath }: QueuedAttachment) => string;
