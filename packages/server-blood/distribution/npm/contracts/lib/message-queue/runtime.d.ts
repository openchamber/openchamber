import { z } from 'zod';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { createSessionKnowledgeRuntime } from '../session-knowledge/runtime.js';
import type { createRoutingRuntime } from '../routing/runtime.js';
import type { ScheduledTaskProvenance, createExistingSessionTasks } from '../scheduled-tasks/existing-session.js';
import type { ScheduledTaskInput } from '../projects/contracts.js';
import { createSessionGoal } from '../session-goal/create.js';
import { type PublicQueuedAttachment, type QueuedAttachment } from './attachments.js';
import { type SkillInstruction } from './skills.js';
import { type QueueSendConfig } from './send-config.js';
import { type QueuedCompactFields, type QueuedCompactState } from './queued-compact.js';
export interface QueuedGoal {
    tokenBudget: number | null;
    objective?: string;
}
export type QueuedContextPart = {
    kind: 'context';
    text: string;
    metadata: QueueRecord;
    instructions?: string;
} | {
    kind: 'instruction' | 'synthetic';
    text: string;
    id?: string;
    metadata?: never;
};
export interface QueuedItemInput extends QueuedCompactFields {
    content: string;
    text: string;
    agentMention?: string;
    skills?: string[];
    attachments: QueuedAttachment[];
    context: QueuedContextPart[];
    contextPreview?: string;
    sendConfig: QueueSendConfig;
    goal?: QueuedGoal;
    scheduledTask?: ScheduledTaskProvenance;
}
export interface QueuedItem extends QueuedItemInput, QueuedCompactState {
    id: string;
    createdAt: number;
    clientKey?: string;
    syntheticIds?: string[];
    skillInstructions?: SkillInstruction[];
}
export interface PublicQueuedItem extends Omit<QueuedItem, 'context' | 'syntheticIds' | 'skillInstructions' | 'actionId' | 'attachments'> {
    attachments: PublicQueuedAttachment[];
}
export interface SessionQueue {
    directory: string;
    items: QueuedItem[];
}
export interface MessageQueueOptions {
    globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeEvent' | 'subscribeStatus'> & Partial<Pick<GlobalMessageStreamHub, 'isConnected'>>;
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    sessionKnowledgeRuntime?: Pick<ReturnType<typeof createSessionKnowledgeRuntime>, 'sync'> | null;
    broadcastGlobalUiEvent?: (event: {
        type: 'openchamber:message-queue.updated';
        properties: {
            revision: number;
            session: MessageQueueSessionSnapshot;
        };
    }) => void;
    onPromptSent?: (sessionId: string) => void;
    beforeScheduledTaskSend?: ReturnType<typeof createExistingSessionTasks>['beforeSend'];
    validateScheduledTaskTarget?: ReturnType<typeof createExistingSessionTasks>['validateTarget'];
    onScheduledTaskResult?: ReturnType<typeof createExistingSessionTasks>['result'];
    resolveAutoSelection?: ReturnType<typeof createRoutingRuntime>['resolveAutoSelection'] | null;
    persistSessionGoal?: Parameters<typeof createSessionGoal>[0]['persistSessionGoal'];
    isDeliveryHeld?: (sessionId: string) => boolean;
    deliveryHoldReady?: Promise<unknown>;
    dataDir: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
    dispatchQuietMs?: number;
    abortHoldMs?: number;
    retryDelayMs?: (failures: number) => number;
    scheduledMaxAttempts?: number;
}
export interface MessageQueueSessionSnapshot {
    sessionId: string;
    directory: string;
    items: PublicQueuedItem[];
    sendingId: string | null;
}
declare const textSchema: z.ZodPipe<z.ZodUnknown, z.ZodTransform<string, unknown>>;
declare const recordSchema: z.ZodPipe<z.ZodUnknown, z.ZodTransform<Record<string, unknown> | null, unknown>>;
export type QueueRecord = NonNullable<z.output<typeof recordSchema>>;
declare const listSchema: z.ZodPipe<z.ZodUnknown, z.ZodTransform<unknown[] | null, unknown>>;
export declare const hasReadableFields: (value: unknown) => value is {
    agent?: unknown;
    message?: unknown;
    status?: unknown;
    statusCode?: unknown;
};
export declare const isInteger: (value: unknown) => value is number;
declare const queuedItemInputSchema: z.ZodPipe<z.ZodUnknown, z.ZodTransform<QueuedItemInput, unknown>>;
export declare const parseQueuedItemInput: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => QueuedItemInput;
export declare function createMessageQueueRuntime({ globalEventHub, buildOpenCodeUrl, getOpenCodeAuthHeaders, sessionKnowledgeRuntime, broadcastGlobalUiEvent, onPromptSent, beforeScheduledTaskSend, validateScheduledTaskTarget, onScheduledTaskResult, resolveAutoSelection, persistSessionGoal, isDeliveryHeld, deliveryHoldReady, dataDir, fetchImpl, now, dispatchQuietMs, abortHoldMs, retryDelayMs, scheduledMaxAttempts, }: MessageQueueOptions): {
    load: () => Promise<void>;
    snapshot: () => {
        revision: number;
        sessions: MessageQueueSessionSnapshot[];
    };
    sessionSnapshot: (sessionId: string) => MessageQueueSessionSnapshot;
    enqueue: (sessionIdInput: string | undefined, directoryInput: z.input<typeof textSchema>, itemInput: z.input<typeof queuedItemInputSchema>, clientKeyInput?: string) => Promise<{
        revision: number;
        session: MessageQueueSessionSnapshot;
        itemId: string | null;
    }>;
    cancelScheduledTask: (projectId: string, taskId: ScheduledTaskInput['id']) => Promise<void>;
    remove: (sessionIdInput: string | undefined, itemId: string | undefined) => Promise<{
        revision: number;
        session: MessageQueueSessionSnapshot;
    }>;
    cancelEnqueue: (sessionIdInput: string | undefined, clientKey: string) => Promise<{
        revision: number;
        session: MessageQueueSessionSnapshot;
    }>;
    take: (sessionIdInput: string | undefined, itemId: string | undefined) => Promise<{
        revision: number;
        session: MessageQueueSessionSnapshot;
        item: QueuedItem;
    }>;
    takeAll: (sessionIdInput: string | undefined) => Promise<{
        revision: number;
        session: MessageQueueSessionSnapshot;
        items: QueuedItem[];
    }>;
    reorder: (sessionIdInput: string | undefined, itemIds: z.input<typeof listSchema>) => Promise<{
        revision: number;
        session: MessageQueueSessionSnapshot;
    }>;
    clear: (sessionIdInput: string | undefined) => Promise<{
        revision: number;
        session: MessageQueueSessionSnapshot;
    }>;
    release: (sessionId: string) => void;
    processPayload: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => void;
    start: () => () => void;
    stop: () => void;
    hasLiveWork: () => boolean;
    flush: () => Promise<void>;
};
export {};
