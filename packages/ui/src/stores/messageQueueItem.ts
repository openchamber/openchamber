import { z } from 'zod';
import type { ContextPartMetadata } from '@/lib/messages/contextParts';
import { toAttachedFile } from './messageQueueAttachments';
import { copyQueuedMentions, type QueuedMentions } from './messageQueueMentions';
import { serverSendConfigSchema, type ScheduledQueueTask, type ServerQueueItem } from './messageQueueServer';
import type { AttachedFile } from './types/sessionTypes';

export type QueuedMessageSendConfig = z.infer<typeof serverSendConfigSchema>;

export interface QueuedMessageGoal {
    objective?: string;
    tokenBudget: number | null;
}

export type QueuedContextPart =
    | { kind: 'context'; text: string; metadata: ContextPartMetadata; instructions?: string }
    | { kind: 'instruction'; text: string }
    | { kind: 'synthetic'; text: string; id?: string };

export interface QueuedMessage extends QueuedMentions {
    id: string;
    content: string;
    text: string;
    attachments?: AttachedFile[];
    context?: QueuedContextPart[];
    contextPreview?: string;
    createdAt: number;
    sendConfig?: QueuedMessageSendConfig;
    goal?: QueuedMessageGoal;
    scheduledTask?: ScheduledQueueTask;
    action?: 'compact';
    actionId?: string;
    actionSelection?: 'captured';
    unanswered?: boolean;
}

export interface QueuedMessageInput extends QueuedMentions {
    content: string;
    text?: string;
    attachments?: AttachedFile[];
    context?: QueuedContextPart[];
    sendConfig?: QueuedMessageSendConfig;
    goal?: QueuedMessageGoal;
    action?: 'compact';
    actionSelection?: 'captured';
}

export const toQueuedMessage = (item: ServerQueueItem): QueuedMessage => {
    const message: QueuedMessage = {
        id: item.id,
        content: item.content,
        text: item.text,
        createdAt: item.createdAt,
    };
    const selection = serverSendConfigSchema.safeParse(item.sendConfig);
    if (selection.success) message.sendConfig = selection.data;
    if (item.goal) message.goal = item.goal;
    if (item.unanswered) message.unanswered = true;
    if ('scheduledTask' in item) message.scheduledTask = item.scheduledTask;
    if ('action' in item) message.action = item.action;
    if ('actionSelection' in item) message.actionSelection = item.actionSelection;
    copyQueuedMentions(item, message);
    if (item.attachments.length > 0) message.attachments = item.attachments.map(toAttachedFile);
    if (item.context) message.context = item.context;
    if (item.contextPreview) message.contextPreview = item.contextPreview;
    return message;
};
