import { z } from 'zod';
import { runtimeFetch, type RuntimeFetchOptions } from '@/lib/runtime-fetch';
import { upstreamRootDirectory, type UpstreamKey } from '@/lib/locations/location';
import { contextPartMetadataSchema } from '@/lib/messages/contextParts';
import { serverAttachmentSchema } from './messageQueueAttachments';
import { serverMentionFields } from './messageQueueMentions';

export const serverSendConfigSchema = z.object({
    providerID: z.string().min(1),
    modelID: z.string().min(1),
    agent: z.string().optional(),
    variant: z.string().optional(),
    keepSessionModel: z.boolean().optional(),
    keepSessionAgent: z.boolean().optional(),
});

const serverGoalSchema = z.object({
    objective: z.string().min(1).optional(),
    tokenBudget: z.number().int().positive().nullable(),
});

const serverContextPartSchema = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('context'),
        text: z.string(),
        metadata: contextPartMetadataSchema,
        instructions: z.string().optional(),
    }),
    z.object({ kind: z.literal('instruction'), text: z.string() }),
    z.object({ kind: z.literal('synthetic'), text: z.string(), id: z.string().optional() }),
]);

const serverItemBaseSchema = z.object({
    id: z.string().min(1),
    clientKey: z.string().optional(),
    createdAt: z.number(),
    content: z.string(),
    text: z.string(),
    ...serverMentionFields,
    attachments: z.array(serverAttachmentSchema),
    context: z.array(serverContextPartSchema).optional(),
    contextPreview: z.string().optional(),
    sendConfig: serverSendConfigSchema,
    goal: serverGoalSchema.optional(),
    unanswered: z.boolean().optional(),
});
const serverCompactCurrentItemSchema = serverItemBaseSchema.extend({
    action: z.literal('compact'),
    actionSelection: z.never().optional(),
    sendConfig: serverSendConfigSchema.partial(),
});
const serverCompactCapturedItemSchema = serverItemBaseSchema.extend({
    action: z.literal('compact'),
    actionSelection: z.literal('captured'),
    sendConfig: serverSendConfigSchema,
});

const scheduledTaskSchema = z.object({
    projectId: z.string().min(1), taskId: z.string().min(1),
});
const serverItemSchema = z.union([
    serverCompactCapturedItemSchema,
    serverCompactCurrentItemSchema,
    serverItemBaseSchema.extend({ scheduledTask: scheduledTaskSchema, sendConfig: serverSendConfigSchema.partial() }),
    serverItemBaseSchema,
]);

export const serverSessionSchema = z.object({
    sessionId: z.string().min(1),
    directory: z.string(),
    items: z.array(serverItemSchema),
    sendingId: z.string().nullable(),
});

const serverSnapshotSchema = z.object({
    revision: z.number(),
    sessions: z.array(serverSessionSchema),
});

export const serverSessionResponseSchema = z.object({
    revision: z.number(),
    session: serverSessionSchema,
});

export const serverEnqueueResponseSchema = serverSessionResponseSchema.extend({ itemId: z.string().min(1).nullable() });
export const serverTakeResponseSchema = serverSessionResponseSchema.extend({ item: serverItemSchema });
export const serverTakeAllResponseSchema = serverSessionResponseSchema.extend({ items: z.array(serverItemSchema) });

export type ScheduledQueueTask = z.infer<typeof scheduledTaskSchema>;
export type ServerQueueSession = z.infer<typeof serverSessionSchema>;
export type ServerQueueItem = z.infer<typeof serverItemSchema>;
export type ServerQueueSnapshot = z.infer<typeof serverSnapshotSchema>;

export const requestJson = async <T,>(schema: z.ZodType<T>, path: string, init?: RuntimeFetchOptions): Promise<T> => {
    const response = await runtimeFetch(path, init);
    if (!response.ok) {
        const error: Error & { status?: number } = new Error(`Message queue request failed (${response.status})`);
        error.status = response.status;
        throw error;
    }
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) throw new Error('Invalid message queue response');
    return parsed.data;
};

export const enqueueErrorKey = (error: unknown) =>
    error instanceof Error && 'status' in error && error.status === 409 ? 'chat.queuedMessage.toast.queueFull' : 'chat.queuedMessage.toast.queueFailed';

export const sessionPath = (sessionId: string) => `/api/message-queue/sessions/${encodeURIComponent(sessionId)}`;

export const sendUnanswered = (target: { sessionId: string; directory: string }, itemId: string) =>
    requestJson(serverSessionResponseSchema, `${sessionPath(target.sessionId)}/items/${encodeURIComponent(itemId)}/send`, { method: 'POST', directory: target.directory });

export const broadcastOwner = (spaceId: string | undefined, nodeId: string | undefined): UpstreamKey => {
    if (spaceId) return `space:${spaceId}`;
    if (nodeId) return `node:${nodeId}`;
    return 'host';
};

export const readOwnerSnapshot = (owner: UpstreamKey, signal?: AbortSignal) => requestJson(
    serverSnapshotSchema,
    '/api/message-queue',
    { directory: upstreamRootDirectory(owner), signal },
);
