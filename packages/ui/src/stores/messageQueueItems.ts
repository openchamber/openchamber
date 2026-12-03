import type { z } from 'zod';
import type { ContextPartMetadata } from '@/lib/messages/contextParts';
import { getQueuedMessagePreview } from '@/lib/messages/queuedMessagePreview';
import { toAttachedFile, toServerAttachment, type ServerQueueAttachmentInput } from './messageQueueAttachments';
import { copyQueuedMentions, type QueuedMentions } from './messageQueueMentions';
import { serverSendConfigSchema, type ScheduledQueueTask, type ServerQueueItem } from './messageQueueServer';
import type { AttachedFile } from './types/sessionTypes';

export type QueuedMessageSendConfig = z.infer<typeof serverSendConfigSchema>;

export interface QueuedMessageGoal {
    objective?: string;
    tokenBudget: number | null;
}

export type QueuedContextPart =
    | {
        kind: 'context';
        text: string;
        metadata: ContextPartMetadata;
        instructions?: string;
    }
    | { kind: 'instruction'; text: string }
    | { kind: 'synthetic'; text: string };

export interface QueuedMessage extends QueuedMentions {
    id: string;
    content: string;
    text: string;
    paused?: true;
    attachments?: AttachedFile[];
    context?: QueuedContextPart[];
    contextPreview?: string;
    createdAt: number;
    sendConfig?: QueuedMessageSendConfig;
    goal?: QueuedMessageGoal;
    scheduledTask?: ScheduledQueueTask;
}

export interface QueuedMessageInput extends QueuedMentions {
    content: string;
    text?: string;
    paused?: true;
    attachments?: AttachedFile[];
    context?: QueuedContextPart[];
    sendConfig?: QueuedMessageSendConfig;
    goal?: QueuedMessageGoal;
}

export type QueuedMessageUpdate = { paused: boolean } | { text: string; previousText: string };

export const selectReadyQueueItems = (queue: readonly QueuedMessage[]): readonly QueuedMessage[] => {
    const checkpoint = queue.findIndex((message) => message.paused === true);
    return checkpoint === -1 ? queue : queue.slice(0, checkpoint);
};

export const toQueuedMessage = (item: ServerQueueItem): QueuedMessage => {
    const message: QueuedMessage = {
        id: item.id,
        content: item.content,
        text: item.text,
        createdAt: item.createdAt,
    };
    const selection = serverSendConfigSchema.safeParse(item.sendConfig);
    if (item.paused) message.paused = true;
    if (selection.success) message.sendConfig = selection.data;
    if (item.goal) message.goal = item.goal;
    if ('scheduledTask' in item) message.scheduledTask = item.scheduledTask;
    copyQueuedMentions(item, message);
    if (item.attachments.length > 0) message.attachments = item.attachments.map(toAttachedFile);
    if (item.context) message.context = item.context;
    if (item.contextPreview) message.contextPreview = item.contextPreview;
    return message;
};

export type ServerQueueItemInput = QueuedMentions & {
    content: string;
    text: string;
    paused?: true;
    attachments: ServerQueueAttachmentInput[];
    context: QueuedContextPart[];
    contextPreview?: string;
    sendConfig: QueuedMessageSendConfig;
    goal?: QueuedMessageGoal;
};

const QUEUE_REQUEST_BUDGET_BYTES = 40 * 1024 * 1024;
const jsonBytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).byteLength;

const withOriginalsWithinBudget = (item: ServerQueueItemInput): ServerQueueItemInput => {
    const originals = item.attachments.map((attachment) => attachment.original);
    const attachments = item.attachments.map(({ original: _original, ...attachment }) => attachment);
    let bytes = jsonBytes({ ...item, attachments });
    const kept = attachments.map((attachment, index) => {
        const original = originals[index];
        if (!original) return attachment;
        const cost = jsonBytes({ original });
        if (bytes + cost > QUEUE_REQUEST_BUDGET_BYTES) return attachment;
        bytes += cost;
        return { ...attachment, original };
    });
    return { ...item, attachments: kept };
};

export const toServerItemInput = (message: QueuedMessageInput, sendConfig: QueuedMessageSendConfig): ServerQueueItemInput => {
    const item: ServerQueueItemInput = {
        content: message.content,
        text: message.text ?? message.content,
        attachments: (message.attachments ?? []).filter((file) => Boolean(file.dataUrl)).map(toServerAttachment),
        context: message.context ?? [],
        sendConfig,
    };
    copyQueuedMentions(message, item);
    if (message.paused) item.paused = true;
    if (message.goal) item.goal = message.goal;
    const contextPreview = getQueuedMessagePreview({ content: '', context: message.context });
    if (contextPreview) item.contextPreview = contextPreview;
    return withOriginalsWithinBudget(item);
};
