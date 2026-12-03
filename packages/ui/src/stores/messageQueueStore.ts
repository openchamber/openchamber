import { create } from 'zustand';
import { devtools, persist, type StorageValue } from 'zustand/middleware';
import { z } from 'zod';
import type { SyncEvent } from '@/lib/opencode/events';
import { createInputHistoryIdentity, createInputHistorySubmission, useInputHistoryStore } from './useInputHistoryStore';
import { createDeferredSafeJSONStorage } from './utils/safeStorage';
import { copyQueuedMentions } from './messageQueueMentions';
import { readOwnerSnapshot, requestJson, serverEnqueueResponseSchema, serverSessionResponseSchema, serverSessionSchema, serverTakeAllResponseSchema, serverTakeResponseSchema, sessionPath, type ServerQueueSession, type ServerQueueSnapshot } from './messageQueueServer';
import { selectReadyQueueItems, toQueuedMessage, toServerItemInput, type QueuedMessage, type QueuedMessageInput, type QueuedMessageUpdate, type ServerQueueItemInput } from './messageQueueItems';
import { updateDesktopSettings } from '@/lib/persistence';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { RuntimeFetchOptions } from '@/lib/runtime-fetch';
import { spaceIdOfDirectory } from '@/lib/spaces/space-route';
import { normalizePath } from '@/lib/pathNormalization';
export type { QueuedContextPart, QueuedMessage, QueuedMessageGoal, QueuedMessageSendConfig } from './messageQueueItems';

export type FollowUpBehavior = 'steer' | 'queue';

const DEFAULT_FOLLOW_UP_BEHAVIOR: FollowUpBehavior = 'queue';

const isFollowUpBehavior = (value: unknown): value is FollowUpBehavior => (
    value === 'steer' || value === 'queue'
);

const normalizeFollowUpBehavior = (
    value: unknown,
    legacyQueueModeEnabled?: boolean | null,
): FollowUpBehavior => {
    if (value === 'immediate') {
        return 'steer';
    }

    if (isFollowUpBehavior(value)) {
        return value;
    }

    if (legacyQueueModeEnabled === false) {
        return 'steer';
    }

    if (legacyQueueModeEnabled === true) {
        return 'queue';
    }

    return DEFAULT_FOLLOW_UP_BEHAVIOR;
};

export const isServerOwnedMessageQueue = (): boolean => !isVSCodeRuntime();

export type MessageQueueTarget = {
    runtimeKey: string;
    directory: string;
    sessionId: string;
};

const MAX_QUEUE_TARGETS = 50;
const MAX_MESSAGES_PER_QUEUE = 20;

export const createMessageQueueTarget = (
    sessionId: string,
    directory: string | null | undefined,
    runtimeKey: string = getRuntimeKey(),
): MessageQueueTarget | null => {
    const normalizedDirectory = normalizePath(directory);
    if (!runtimeKey || !normalizedDirectory || !sessionId) return null;
    return { runtimeKey, directory: normalizedDirectory, sessionId };
};

export const getMessageQueueKey = (target: MessageQueueTarget): string =>
    `${target.runtimeKey}\n${target.directory}\n${target.sessionId}`;

export const parseMessageQueueKey = (key: string): MessageQueueTarget | null => {
    const [runtimeKey, directory, ...sessionParts] = key.split('\n');
    return createMessageQueueTarget(sessionParts.join('\n'), directory, runtimeKey);
};

const queueRowKey = (queueKey: string, id: string) => `${queueKey}\0${id}`;

type ServerQueueRequestBody =
    | { directory: string; item: ServerQueueItemInput; clientKey?: string }
    | { itemIds: string[] }
    | QueuedMessageUpdate;

const jsonInit = (method: string, body?: ServerQueueRequestBody): RequestInit => {
    if (body === undefined) return { method };
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
};

const queueOwnerOf = (directory: string): string => spaceIdOfDirectory(directory) ?? '';
const ownerRevisionKey = (runtimeKey: string, owner: string): string => `${runtimeKey}\n${owner}`;

const toOwner = (target: MessageQueueTarget, init: RequestInit): RuntimeFetchOptions => ({ ...init, directory: target.directory });

const serverOwnedRuntimeKeys = new Set<string>();
type LegacyQueueMigration = {
    items: Array<{ target: MessageQueueTarget; message: QueuedMessage }>;
    pending: Promise<void> | null;
};
const legacyMigrations = new Map<string, LegacyQueueMigration>();

const appliedRevisions = new Map<string, number>();
const snapshotRevisions = new Map<string, number>();
let hydrationGeneration = 0;

interface MessageQueueState {
    queuedMessages: Record<string, QueuedMessage[]>;
    quarantinedLegacyMessages: Record<string, QueuedMessage[]>;
    followUpBehavior: FollowUpBehavior;
    sendingIds: Record<string, string[]>;
}

export type PendingQueueItem = { itemId: Promise<string | null>; isCurrent: () => boolean };
export type PendingQueueDrag = { id: string; item: PendingQueueItem };

interface MessageQueueActions {
    addToQueue: (target: MessageQueueTarget, message: QueuedMessageInput) => Promise<void>;
    capturePendingQueueItem: (target: MessageQueueTarget, messageId: string, signal?: AbortSignal) => PendingQueueItem | undefined;
    removeFromQueue: (target: MessageQueueTarget, messageId: string) => void;
    updateQueuedItem: (target: MessageQueueTarget, messageId: string, update: QueuedMessageUpdate) => Promise<void>;
    reorderQueue: (target: MessageQueueTarget, fromId: string, toId: string, drag?: PendingQueueDrag) => void;
    popToInput: (target: MessageQueueTarget, messageId: string, signal?: AbortSignal) => Promise<QueuedMessage | null>;
    takeForSend: (target: MessageQueueTarget, messageId?: string, pending?: PendingQueueItem) => Promise<QueuedMessage[]>;
    clearQueue: (target: MessageQueueTarget) => void;
    forgetQueue: (target: MessageQueueTarget) => void;
    clearAllQueues: () => void;
    markSending: (target: MessageQueueTarget, messageId: string) => void;
    clearSending: (target: MessageQueueTarget, messageId: string) => void;
    getSendableQueue: (target: MessageQueueTarget) => readonly QueuedMessage[];
    followSessionMove: (destination: MessageQueueTarget) => void;
    locateQueuedMessage: (target: MessageQueueTarget, messageId: string) => MessageQueueTarget;
    setFollowUpBehavior: (behavior: FollowUpBehavior) => void;
    getQueueForTarget: (target: MessageQueueTarget) => QueuedMessage[];
    hydrate: () => Promise<void>;
    resync: () => Promise<void>;
    refreshSpaceQueue: (spaceId: string) => Promise<void>;
    applyServerSession: (session: ServerQueueSession, revision: number, expectedRuntimeKey: string, owner?: string) => void;
    resetForRuntimeSwitch: (previousRuntimeKey: string | null | undefined) => void;
}

type MessageQueueStore = MessageQueueState & MessageQueueActions;

type PersistedQueuedMessage = Omit<QueuedMessage, 'text'> & { text?: string };

type PersistedMessageQueueState = {
    queuedMessages?: Record<string, PersistedQueuedMessage[]>;
    quarantinedLegacyMessages?: Record<string, PersistedQueuedMessage[]>;
    followUpBehavior?: FollowUpBehavior;
    queueModeEnabled?: boolean;
};

const withDeliveryText = (queues: Record<string, PersistedQueuedMessage[]>): Record<string, QueuedMessage[]> => (
    Object.fromEntries(Object.entries(queues).map(([key, queue]) => [
        key,
        queue.map((message) => ({ ...message, text: message.text ?? message.content })),
    ]))
);

type PersistedQueueStore = Pick<MessageQueueState, 'queuedMessages' | 'quarantinedLegacyMessages' | 'followUpBehavior'>;

export const migrateMessageQueueState = (persistedState: unknown, version: number): PersistedQueueStore => {
    const state = (persistedState ?? {}) as PersistedMessageQueueState;
    const legacyQueues = version < 2 ? (state.queuedMessages ?? {}) : {};
    return {
        queuedMessages: version < 2 ? {} : withDeliveryText(state.queuedMessages ?? {}),
        quarantinedLegacyMessages: withDeliveryText({
            ...(state.quarantinedLegacyMessages ?? {}),
            ...legacyQueues,
        }),
        followUpBehavior: normalizeFollowUpBehavior(state.followUpBehavior, state.queueModeEnabled ?? null),
    };
};

const storedQueueEnvelopeSchema = z.object({ state: z.unknown(), version: z.number().optional() });

let flushedQueues: Record<string, QueuedMessage[]> = {};
const clearedQueueKeys = new Set<string>();

const readStoredQueues = (stored: string | null): Record<string, QueuedMessage[]> | null => {
    if (stored === null) return {};
    let json: unknown;
    try {
        json = JSON.parse(stored);
    } catch {
        return null;
    }
    const envelope = storedQueueEnvelopeSchema.safeParse(json);
    if (!envelope.success) return null;
    try {
        return migrateMessageQueueState(envelope.data.state, envelope.data.version ?? 0).queuedMessages ?? {};
    } catch {
        return null;
    }
};

const mergeQueuesWithStored = (
    pending: StorageValue<PersistedQueueStore>,
    stored: string | null,
): StorageValue<PersistedQueueStore> => {
    const ours = pending.state.queuedMessages;
    const previous = flushedQueues;
    flushedQueues = ours;
    const cleared = [...clearedQueueKeys];
    clearedQueueKeys.clear();
    if (isServerOwnedMessageQueue()) return pending;
    const storedQueues = readStoredQueues(stored);
    if (!storedQueues) return pending;
    const queuedMessages = { ...storedQueues };
    for (const key of cleared) {
        if (!ours[key]) delete queuedMessages[key];
    }
    for (const key of new Set([...Object.keys(previous), ...Object.keys(ours)])) {
        if (ours[key] === previous[key]) continue;
        const queue = ours[key];
        if (queue) queuedMessages[key] = queue;
        else delete queuedMessages[key];
    }
    return { ...pending, state: { ...pending.state, queuedMessages } };
};

const withoutKey = <T,>(record: Record<string, T>, key: string): Record<string, T> => {
    const { [key]: _removed, ...rest } = record;
    void _removed;
    return rest;
};

const removeMessageLocally = (
    state: Pick<MessageQueueState, 'queuedMessages'>,
    key: string,
    messageId: string,
): Pick<MessageQueueState, 'queuedMessages'> => {
    const newQueue = (state.queuedMessages[key] ?? []).filter((m) => m.id !== messageId);
    if (newQueue.length === 0) return { queuedMessages: withoutKey(state.queuedMessages, key) };
    return { queuedMessages: { ...state.queuedMessages, [key]: newQueue } };
};

const clearSessionProjection = (
    state: Pick<MessageQueueState, 'queuedMessages' | 'sendingIds'>,
    runtimeKey: string,
    sessionId: string,
    revision: number,
    owner?: string,
): Pick<MessageQueueState, 'queuedMessages' | 'sendingIds'> => {
    let queuedMessages = state.queuedMessages;
    let sendingIds = state.sendingIds;
    for (const key of new Set([...Object.keys(queuedMessages), ...Object.keys(sendingIds)])) {
        const parsed = parseMessageQueueKey(key);
        if (parsed?.runtimeKey !== runtimeKey || parsed.sessionId !== sessionId) continue;
        if (owner !== undefined && queueOwnerOf(parsed.directory) !== owner) continue;
        if ((appliedRevisions.get(key) ?? -1) > revision) continue;
        appliedRevisions.set(key, revision);
        queuedMessages = withoutKey(queuedMessages, key);
        sendingIds = withoutKey(sendingIds, key);
    }
    return { queuedMessages, sendingIds };
};

const newestSessionRevision = (runtimeKey: string, owner: string, sessionId: string): number => {
    let newest = -1;
    for (const [key, revision] of appliedRevisions) {
        if (revision <= newest) continue;
        const parsed = parseMessageQueueKey(key);
        if (parsed?.runtimeKey === runtimeKey && parsed.sessionId === sessionId && queueOwnerOf(parsed.directory) === owner) {
            newest = revision;
        }
    }
    return newest;
};

export const useMessageQueueStore = create<MessageQueueStore>()(
    devtools(
        persist(
            (set, get) => {
                let hydration: { runtimeKey: string; promise: Promise<void> } | null = null;
                let resyncRequested = false;
                const pendingEnqueues = new Map<string, Promise<string | null>>();
                const removedEnqueues = new Set<string>();
                const cancellingEnqueues = new Set<string>();
                const cancelHandle = (runtimeKey: string, sessionId: string, clientKey = '') => `${runtimeKey}\n${sessionId}\0${clientKey}`;
                const visibleQueue = (session: ServerQueueSession, runtimeKey: string) => session.items
                    .filter((item) => !cancellingEnqueues.has(cancelHandle(runtimeKey, session.sessionId, item.clientKey))).map(toQueuedMessage);
                const reorderRequests = new Map<string, symbol>();
                const capturePendingQueueItem: MessageQueueActions['capturePendingQueueItem'] = (target, messageId, signal) => {
                    const itemId = pendingEnqueues.get(queueRowKey(getMessageQueueKey(target), messageId));
                    if (!itemId) return;
                    const isRuntime = captureRuntimeInstance();
                    return { itemId, isCurrent: () => !signal?.aborted && isRuntime() && target.runtimeKey === getRuntimeKey() };
                };
                const applyServerSession = (session: ServerQueueSession, revision: number, expectedRuntimeKey: string, owner = '') => {
                    if (expectedRuntimeKey !== getRuntimeKey()) return;
                    if (queueOwnerOf(session.directory) !== owner) return;
                    if ((snapshotRevisions.get(ownerRevisionKey(expectedRuntimeKey, owner)) ?? -1) > revision) return;
                    const target = createMessageQueueTarget(session.sessionId, session.directory, expectedRuntimeKey);
                    if (!target) {
                        if (session.items.length > 0) return;
                        set((state) => clearSessionProjection(state, expectedRuntimeKey, session.sessionId, revision));
                        return;
                    }
                    const key = getMessageQueueKey(target);
                    if (newestSessionRevision(expectedRuntimeKey, owner, session.sessionId) > revision) return;
                    set((state) => {
                        const cleared = clearSessionProjection(state, expectedRuntimeKey, session.sessionId, revision, owner);
                        appliedRevisions.set(key, revision);
                        const queue = visibleQueue(session, expectedRuntimeKey);
                        const queuedMessages = queue.length > 0
                            ? { ...cleared.queuedMessages, [key]: queue }
                            : cleared.queuedMessages;
                        const sendingIds = session.sendingId
                            ? { ...cleared.sendingIds, [key]: [session.sendingId] }
                            : cleared.sendingIds;
                        return { queuedMessages, sendingIds };
                    });
                };

                const refreshSession = async (target: MessageQueueTarget) => {
                    if (target.runtimeKey !== getRuntimeKey()) return false;
                    const isRuntime = captureRuntimeInstance();
                    const owner = queueOwnerOf(target.directory);
                    try {
                        const snapshot = await readOwnerSnapshot(owner, AbortSignal.timeout(15_000));
                        if (!isRuntime()) return false;
                        const session = snapshot.sessions.find((entry) => entry.sessionId === target.sessionId)
                            ?? { sessionId: target.sessionId, directory: target.directory, items: [], sendingId: null };
                        applyServerSession(session, snapshot.revision, target.runtimeKey, owner);
                        return true;
                    } catch {
                        // Offline: keep the optimistic projection; the next broadcast or hydration corrects it.
                        return false;
                    }
                };

                const serverMutation = async (
                    target: MessageQueueTarget,
                    path: string,
                    init: RequestInit,
                ) => {
                    try {
                        const result = await requestJson(serverSessionResponseSchema, path, toOwner(target, init));
                        applyServerSession(result.session, result.revision, target.runtimeKey, queueOwnerOf(target.directory));
                    } catch (error) {
                        console.warn('[queue] server update failed:', error);
                        const refreshed = await refreshSession(target);
                        return refreshed && error instanceof Error && 'status' in error && error.status === 400;
                    }
                };

                const applyOwnerSnapshot = (snapshot: ServerQueueSnapshot, runtimeKey: string, owner: string): boolean => {
                    const revisionKey = ownerRevisionKey(runtimeKey, owner);
                    if ((snapshotRevisions.get(revisionKey) ?? -1) > snapshot.revision) return false;
                    snapshotRevisions.set(revisionKey, snapshot.revision);
                    set((state) => {
                        const isNewerThanSnapshot = (key: string) => (appliedRevisions.get(key) ?? -1) > snapshot.revision;
                        const isOwned = (key: string) => {
                            const parsed = parseMessageQueueKey(key);
                            return parsed?.runtimeKey === runtimeKey && queueOwnerOf(parsed.directory) === owner;
                        };
                        const keep = (key: string) => !isOwned(key) || isNewerThanSnapshot(key);
                        const queuedMessages: Record<string, QueuedMessage[]> = {};
                        const sendingIds: Record<string, string[]> = {};
                        for (const [key, queue] of Object.entries(state.queuedMessages)) {
                            if (keep(key)) queuedMessages[key] = queue;
                        }
                        for (const [key, ids] of Object.entries(state.sendingIds)) {
                            if (keep(key)) sendingIds[key] = ids;
                        }
                        for (const session of snapshot.sessions) {
                            if (queueOwnerOf(session.directory) !== owner) continue;
                            const target = createMessageQueueTarget(session.sessionId, session.directory, runtimeKey);
                            if (!target) continue;
                            const key = getMessageQueueKey(target);
                            if (newestSessionRevision(runtimeKey, owner, session.sessionId) > snapshot.revision) continue;
                            appliedRevisions.set(key, snapshot.revision);
                            const queue = visibleQueue(session, runtimeKey);
                            if (queue.length > 0) queuedMessages[key] = queue;
                            if (session.sendingId) sendingIds[key] = [session.sendingId];
                        }
                        return { queuedMessages, sendingIds };
                    });
                    return true;
                };

                return {
                    queuedMessages: {},
                    quarantinedLegacyMessages: {},
                    followUpBehavior: DEFAULT_FOLLOW_UP_BEHAVIOR,
                    sendingIds: {},

                    addToQueue: async (target, message) => {
                        const key = getMessageQueueKey(target);
                        const serverOwned = isServerOwnedMessageQueue();
                        const id = `queued-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
                        const queuedMessage: QueuedMessage = {
                            id,
                            content: message.content,
                            text: message.text ?? message.content,
                            createdAt: Date.now(),
                            sendConfig: message.sendConfig,
                        };
                        copyQueuedMentions(message, queuedMessage);
                        if (message.paused) queuedMessage.paused = true;
                        if (message.attachments && message.attachments.length > 0) queuedMessage.attachments = message.attachments;
                        if (message.context && message.context.length > 0) queuedMessage.context = message.context;
                        if (message.goal) queuedMessage.goal = message.goal;

                        set((state) => {
                            const currentQueue = state.queuedMessages[key] ?? [];
                            const nextQueue = [...currentQueue, queuedMessage];
                            if (serverOwned) return { queuedMessages: { ...state.queuedMessages, [key]: nextQueue } };
                            if (currentQueue.length >= MAX_MESSAGES_PER_QUEUE && currentQueue.some((entry) => entry.paused)) {
                                throw new Error('Message queue is full');
                            }
                            const queuedMessages = {
                                ...state.queuedMessages,
                                [key]: nextQueue.slice(-MAX_MESSAGES_PER_QUEUE),
                            };
                            const keys = Object.keys(queuedMessages);
                            if (keys.length > MAX_QUEUE_TARGETS) {
                                const evictable = keys.filter((entry) => entry !== key && !queuedMessages[entry]?.some((item) => item.paused));
                                if (evictable.length < keys.length - MAX_QUEUE_TARGETS) throw new Error('Message queue is full');
                                evictable.sort((left, right) => (
                                    (queuedMessages[left]?.[0]?.createdAt ?? 0) - (queuedMessages[right]?.[0]?.createdAt ?? 0)
                                ));
                                for (const staleKey of evictable.slice(0, keys.length - MAX_QUEUE_TARGETS)) delete queuedMessages[staleKey];
                            }
                            return {
                                queuedMessages,
                            };
                        });

                        if (!serverOwned) return;
                        if (!message.sendConfig) {
                            set((state) => removeMessageLocally(state, key, id));
                            throw new Error('A queued message needs a provider and model to be delivered later.');
                        }
                        const historyIdentity = createInputHistoryIdentity(target.runtimeKey, target.directory, target.sessionId);
                        const historySubmission = createInputHistorySubmission(message.content, message.attachments ?? []);
                        const isRuntime = captureRuntimeInstance();
                        const enqueueKey = queueRowKey(key, id);
                        try {
                            const receipt = requestJson(serverEnqueueResponseSchema, `${sessionPath(target.sessionId)}/items`, toOwner(target, jsonInit('POST', {
                                directory: target.directory,
                                item: toServerItemInput(message, message.sendConfig),
                                clientKey: id,
                            }))).then((result) => {
                                set((state) => removeMessageLocally(state, key, id));
                                const owner = queueOwnerOf(target.directory);
                                if (isRuntime() && newestSessionRevision(target.runtimeKey, owner, target.sessionId) < result.revision) applyServerSession(result.session, result.revision, target.runtimeKey, owner);
                                if (historyIdentity) useInputHistoryStore.getState().appendSubmissions(historyIdentity, [historySubmission]);
                                return result.itemId;
                            });
                            pendingEnqueues.set(enqueueKey, receipt.catch(() => null));
                            await receipt;
                        } catch (error) {
                            set((state) => removeMessageLocally(state, key, id));
                            if (isRuntime()) void refreshSession(target);
                            if (!removedEnqueues.has(enqueueKey)) throw error;
                        } finally {
                            pendingEnqueues.delete(enqueueKey);
                            removedEnqueues.delete(enqueueKey);
                        }
                    },

                    capturePendingQueueItem,

                    updateQueuedItem: async (target, messageId, update) => {
                        if (target.runtimeKey !== getRuntimeKey()) return;
                        const key = getMessageQueueKey(target);
                        if (isServerOwnedMessageQueue()) {
                            const isRuntime = captureRuntimeInstance();
                            const pending = capturePendingQueueItem(target, messageId);
                            const itemId = pending ? await pending.itemId : messageId;
                            if (!itemId || (pending && !pending.isCurrent())) return;
                            const path = `${sessionPath(target.sessionId)}/items/${encodeURIComponent(itemId)}`;
                            try {
                                const result = await requestJson(serverSessionResponseSchema, path, toOwner(target, jsonInit('PATCH', update)));
                                if (isRuntime()) applyServerSession(result.session, result.revision, target.runtimeKey, queueOwnerOf(target.directory));
                            } catch (error) {
                                if (isRuntime()) void refreshSession(target);
                                throw error;
                            }
                            return;
                        }

                        set((state) => {
                            const queue = state.queuedMessages[key] ?? [];
                            const item = queue.find((message) => message.id === messageId);
                            if (!item || item.scheduledTask || state.sendingIds[key]?.includes(messageId)) {
                                throw new Error('Queued message cannot be updated');
                            }
                            const next = { ...item };
                            if ('paused' in update) {
                                if (update.paused === Boolean(item.paused)) return state;
                                if (update.paused) next.paused = true;
                                else delete next.paused;
                            } else {
                                if (selectReadyQueueItems(queue).includes(item) || item.text !== update.previousText) {
                                    throw new Error('Queued message changed before it could be edited');
                                }
                                const text = update.text.replace(/^\n+|\n+$/g, '');
                                if (text.length > 200_000 || (!text.trim() && (item.goal || (!item.attachments?.length && !item.context?.length)))) {
                                    throw new Error('Invalid queued message text');
                                }
                                if (item.text === text) return state;
                                next.content = text;
                                next.text = text;
                            }
                            return { queuedMessages: { ...state.queuedMessages, [key]: queue.map((message) => message === item ? next : message) } };
                        });
                    },

                    removeFromQueue: (target, messageId) => {
                        const key = getMessageQueueKey(target);
                        const pending = capturePendingQueueItem(target, messageId);
                        const remove = (itemId: string, localKey = key) => {
                            set((state) => removeMessageLocally(state, localKey, itemId));
                            if (isServerOwnedMessageQueue()) void serverMutation(target, `${sessionPath(target.sessionId)}/items/${encodeURIComponent(itemId)}`, jsonInit('DELETE'));
                        };
                        if (!pending) return remove(messageId);
                        set((state) => removeMessageLocally(state, key, messageId));
                        removedEnqueues.add(queueRowKey(key, messageId));
                        const handle = cancelHandle(target.runtimeKey, target.sessionId, messageId);
                        cancellingEnqueues.add(handle);
                        const owner = queueOwnerOf(target.directory);
                        void requestJson(serverSessionResponseSchema, `${sessionPath(target.sessionId)}/enqueues/${encodeURIComponent(messageId)}`, toOwner(target, jsonInit('DELETE'))).then((result) => {
                            cancellingEnqueues.delete(handle);
                            applyServerSession(result.session, result.revision, target.runtimeKey, owner);
                        }, (error: unknown) => {
                            cancellingEnqueues.delete(handle);
                            console.warn('[queue] failed to cancel a queued message:', error);
                            if (error instanceof Error && 'status' in error && error.status === 409) return void refreshSession(target);
                            void pending.itemId.then((itemId) => {
                                if (!itemId || !pending.isCurrent()) return void refreshSession(target);
                                const row = get().locateQueuedMessage(target, itemId);
                                remove(itemId, queueOwnerOf(row.directory) === owner ? getMessageQueueKey(row) : key);
                            });
                        });
                    },

                    reorderQueue: (target, fromId, toId, drag) => {
                        if (fromId === toId) return;
                        const key = getMessageQueueKey(target);
                        const currentQueue = get().queuedMessages[key];
                        if (!currentQueue) return;
                        const start = drag?.id === fromId ? drag : undefined;
                        const listed = (id: string) => currentQueue.some((m) => m.id === id);
                        if (!(start || listed(fromId)) || !listed(toId)) return;

                        const request = Symbol();
                        reorderRequests.set(key, request);
                        const finish = () => {
                            if (reorderRequests.get(key) === request) reorderRequests.delete(key);
                        };
                        const move = (from: string, to: string, retry = false) => {
                            if (reorderRequests.get(key) !== request) return;
                            const queue = get().queuedMessages[key] ?? [];
                            const fromIndex = queue.findIndex((item) => item.id === from);
                            const toIndex = queue.findIndex((item) => item.id === to);
                            if (fromIndex === -1 || toIndex === -1) return finish();
                            const newQueue = queue.filter(({ id }) => id !== from);
                            newQueue.splice(toIndex, 0, queue[fromIndex]);
                            set((state) => ({ queuedMessages: { ...state.queuedMessages, [key]: newQueue } }));
                            if (!isServerOwnedMessageQueue()) return finish();
                            const itemIds = newQueue.map(({ id }) => id).filter((id) => !pendingEnqueues.has(queueRowKey(key, id)));
                            const isRuntime = captureRuntimeInstance();
                            const mayHaveUnseenItem = !retry && [...pendingEnqueues.keys()].some((id) => id.startsWith(`${key}\0`));
                            void serverMutation(target, `${sessionPath(target.sessionId)}/order`, jsonInit('PUT', { itemIds })).then((invalidOrder) => {
                                if (invalidOrder && mayHaveUnseenItem && isRuntime()) move(from, to, true);
                                else finish();
                            });
                        };
                        const from = start?.item ?? capturePendingQueueItem(target, fromId);
                        const to = capturePendingQueueItem(target, toId);
                        if (!from && !to) {
                            move(fromId, toId);
                            return;
                        }
                        void Promise.all([from?.itemId ?? fromId, to?.itemId ?? toId]).then(([source, destination]) => {
                            if (source && destination && (!from || from.isCurrent()) && (!to || to.isCurrent())) move(source, destination);
                            else finish();
                        });
                    },

                    popToInput: async (target, messageId, signal) => {
                        const [message] = await get().takeForSend(target, messageId, capturePendingQueueItem(target, messageId, signal));
                        return message ?? null;
                    },

                    takeForSend: async (target, messageId, capturedItem) => {
                        const key = getMessageQueueKey(target);
                        if (isServerOwnedMessageQueue()) {
                            try {
                                const owner = queueOwnerOf(target.directory);
                                if (messageId) {
                                    const pending = capturedItem ?? capturePendingQueueItem(target, messageId);
                                    const itemId = pending ? await pending.itemId : messageId;
                                    if (!itemId || (pending && !pending.isCurrent())) return [];
                                    const result = await requestJson(
                                        serverTakeResponseSchema,
                                        `${sessionPath(target.sessionId)}/items/${encodeURIComponent(itemId)}/take`,
                                        toOwner(target, jsonInit('POST')),
                                    );
                                    applyServerSession(result.session, result.revision, target.runtimeKey, owner);
                                    return [toQueuedMessage(result.item)];
                                }
                                const result = await requestJson(serverTakeAllResponseSchema, `${sessionPath(target.sessionId)}/take`, toOwner(target, jsonInit('POST')));
                                applyServerSession(result.session, result.revision, target.runtimeKey, owner);
                                return result.items.map(toQueuedMessage);
                            } catch (error) {
                                await refreshSession(target);
                                throw error;
                            }
                        }

                        const state = get();
                        const sending = state.sendingIds[key] ?? [];
                        const taken = selectReadyQueueItems(state.queuedMessages[key] ?? []).filter((message) => (
                            (messageId ? message.id === messageId : true) && !sending.includes(message.id)
                        ));
                        if (taken.length === 0) return [];
                        const takenIds = new Set(taken.map((message) => message.id));
                        set((prevState) => {
                            const remaining = (prevState.queuedMessages[key] ?? []).filter((message) => !takenIds.has(message.id));
                            if (remaining.length === 0) return { queuedMessages: withoutKey(prevState.queuedMessages, key) };
                            return { queuedMessages: { ...prevState.queuedMessages, [key]: remaining } };
                        });
                        return taken;
                    },

                    clearQueue: (target) => {
                        const key = getMessageQueueKey(target);
                        set((state) => {
                            const sending = state.sendingIds[key] ?? [];
                            const retained = (state.queuedMessages[key] ?? []).filter((m) => sending.includes(m.id));
                            if (retained.length > 0) {
                                return { queuedMessages: { ...state.queuedMessages, [key]: retained } };
                            }
                            clearedQueueKeys.add(key);
                            return { queuedMessages: withoutKey(state.queuedMessages, key) };
                        });
                        if (isServerOwnedMessageQueue()) {
                            void serverMutation(target, sessionPath(target.sessionId), jsonInit('DELETE'));
                        }
                    },

                    forgetQueue: (target) => {
                        const key = getMessageQueueKey(target);
                        appliedRevisions.delete(key);
                        clearedQueueKeys.add(key);
                        set((state) => ({
                            queuedMessages: withoutKey(state.queuedMessages, key),
                            sendingIds: withoutKey(state.sendingIds, key),
                        }));
                    },

                    clearAllQueues: () => {
                        set({ queuedMessages: {}, sendingIds: {} });
                    },

                    markSending: (target, messageId) => {
                        const key = getMessageQueueKey(target);
                        set((state) => {
                            const current = state.sendingIds[key] ?? [];
                            if (current.includes(messageId)) return state;
                            return { sendingIds: { ...state.sendingIds, [key]: [...current, messageId] } };
                        });
                    },

                    clearSending: (target, messageId) => {
                        const key = getMessageQueueKey(target);
                        set((state) => {
                            const current = state.sendingIds[key];
                            if (!current || !current.includes(messageId)) return state;
                            const next = current.filter((id) => id !== messageId);
                            if (next.length === 0) return { sendingIds: withoutKey(state.sendingIds, key) };
                            return { sendingIds: { ...state.sendingIds, [key]: next } };
                        });
                    },

                    getSendableQueue: (target) => {
                        const key = getMessageQueueKey(target);
                        const state = get();
                        const queue = selectReadyQueueItems(state.queuedMessages[key] ?? []);
                        const sending = state.sendingIds[key];
                        if (!sending || sending.length === 0) return queue;
                        return queue.filter((message) => !sending.includes(message.id));
                    },

                    followSessionMove: (destination) => {
                        if (isServerOwnedMessageQueue()) return;
                        const destinationKey = getMessageQueueKey(destination);
                        set((state) => {
                            const queuedMessages = { ...state.queuedMessages };
                            const sendingIds = { ...state.sendingIds };
                            let moved = false;
                            for (const key of new Set([...Object.keys(state.queuedMessages), ...Object.keys(state.sendingIds)])) {
                                if (key === destinationKey) continue;
                                const parsed = parseMessageQueueKey(key);
                                if (parsed?.runtimeKey !== destination.runtimeKey || parsed.sessionId !== destination.sessionId) continue;
                                moved = true;
                                const messages = queuedMessages[key] ?? [];
                                delete queuedMessages[key];
                                if (messages.length > 0) {
                                    const existing = queuedMessages[destinationKey] ?? [];
                                    queuedMessages[destinationKey] = [...existing, ...messages.filter((message) => !existing.some((entry) => entry.id === message.id))];
                                }
                                const ids = sendingIds[key] ?? [];
                                delete sendingIds[key];
                                if (ids.length > 0) sendingIds[destinationKey] = [...new Set([...(sendingIds[destinationKey] ?? []), ...ids])];
                            }
                            return moved ? { queuedMessages, sendingIds } : {};
                        });
                    },

                    locateQueuedMessage: (target, messageId) => {
                        const { queuedMessages, sendingIds } = get();
                        for (const key of new Set([...Object.keys(queuedMessages), ...Object.keys(sendingIds)])) {
                            const parsed = parseMessageQueueKey(key);
                            if (parsed?.runtimeKey !== target.runtimeKey || parsed.sessionId !== target.sessionId) continue;
                            if (queuedMessages[key]?.some((message) => message.id === messageId) || sendingIds[key]?.includes(messageId)) return parsed;
                        }
                        return target;
                    },

                    setFollowUpBehavior: (behavior) => {
                        set({ followUpBehavior: behavior });
                        void updateDesktopSettings({ followUpBehavior: behavior });
                    },

                    getQueueForTarget: (target) => {
                        return get().queuedMessages[getMessageQueueKey(target)] ?? [];
                    },

                    hydrate: () => {
                        if (!isServerOwnedMessageQueue()) return Promise.resolve();
                        const runtimeKey = getRuntimeKey();
                        if (hydration?.runtimeKey === runtimeKey) return hydration.promise;
                        const generation = ++hydrationGeneration;
                        const isCurrent = () => generation === hydrationGeneration && runtimeKey === getRuntimeKey();
                        const promise = (async () => {
                            let migration = legacyMigrations.get(runtimeKey);
                            if (!migration) {
                                const items = Object.entries(get().queuedMessages).flatMap(([key, queue]) => {
                                    const target = parseMessageQueueKey(key);
                                    if (!target || target.runtimeKey !== runtimeKey) return [];
                                    return queue.map((message) => ({ target, message }));
                                });
                                migration = { items, pending: null };
                                legacyMigrations.set(runtimeKey, migration);
                            }
                            while (migration.pending || migration.items.length > 0) {
                                if (!isCurrent()) return;
                                if (migration.pending) {
                                    await migration.pending;
                                    continue;
                                }
                                const next = migration.items.shift();
                                if (!next?.message.sendConfig) continue;
                                const { target, message } = next;
                                const upload = requestJson(serverSessionResponseSchema, `${sessionPath(target.sessionId)}/items`, toOwner(target, jsonInit('POST', {
                                    directory: target.directory,
                                    item: toServerItemInput(message, next.message.sendConfig),
                                }))).then(() => undefined).catch((error) => {
                                    console.warn('[queue] failed to migrate a locally queued message to the server:', error);
                                });
                                migration.pending = upload;
                                const owner = migration;
                                void upload.then(() => { if (owner.pending === upload) owner.pending = null; });
                                await upload;
                            }
                            if (!isCurrent()) return;

                            do {
                                resyncRequested = false;
                                let snapshot: ServerQueueSnapshot;
                                try {
                                    snapshot = await readOwnerSnapshot('', AbortSignal.timeout(15_000));
                                } catch (error) {
                                    if (!isCurrent()) return;
                                    if (resyncRequested) continue;
                                    throw error;
                                }
                                if (!isCurrent()) return;
                                serverOwnedRuntimeKeys.add(runtimeKey);
                                if (!applyOwnerSnapshot(snapshot, runtimeKey, '')) continue;
                            } while (resyncRequested && isCurrent());
                        })();
                        const run = { runtimeKey, promise };
                        hydration = run;
                        const release = () => { if (hydration === run) hydration = null; };
                        void promise.then(release, release);
                        return promise;
                    },

                    resync: () => {
                        if (hydration?.runtimeKey === getRuntimeKey()) resyncRequested = true;
                        return get().hydrate();
                    },

                    refreshSpaceQueue: async (spaceId) => {
                        if (!isServerOwnedMessageQueue()) return;
                        const runtimeKey = getRuntimeKey();
                        let snapshot: ServerQueueSnapshot;
                        try {
                            snapshot = await readOwnerSnapshot(spaceId, AbortSignal.timeout(15_000));
                        } catch {
                            return;
                        }
                        if (runtimeKey !== getRuntimeKey()) return;
                        serverOwnedRuntimeKeys.add(runtimeKey);
                        applyOwnerSnapshot(snapshot, runtimeKey, spaceId);
                    },

                    applyServerSession,

                    resetForRuntimeSwitch: (previousRuntimeKey) => {
                        const pending = new Set(pendingEnqueues.keys());
                        pendingEnqueues.clear();
                        reorderRequests.clear();
                        hydrationGeneration += 1;
                        hydration = null;
                        resyncRequested = false;
                        if (previousRuntimeKey) {
                            for (const key of snapshotRevisions.keys()) {
                                if (key.startsWith(`${previousRuntimeKey}\n`)) snapshotRevisions.delete(key);
                            }
                            for (const key of appliedRevisions.keys()) {
                                if (parseMessageQueueKey(key)?.runtimeKey === previousRuntimeKey) appliedRevisions.delete(key);
                            }
                        }
                        if (!previousRuntimeKey) return;
                        const serverOwned = serverOwnedRuntimeKeys.has(previousRuntimeKey);
                        if (!serverOwned && pending.size === 0) return;
                        set((state) => {
                            const queuedMessages: Record<string, QueuedMessage[]> = {};
                            const sendingIds: Record<string, string[]> = {};
                            for (const [key, queue] of Object.entries(state.queuedMessages)) {
                                if (parseMessageQueueKey(key)?.runtimeKey !== previousRuntimeKey) queuedMessages[key] = queue;
                                else if (!serverOwned) {
                                    const retained = queue.filter(({ id }) => !pending.has(queueRowKey(key, id)));
                                    if (retained.length) queuedMessages[key] = retained;
                                }
                            }
                            for (const [key, ids] of Object.entries(state.sendingIds)) {
                                if (!serverOwned || parseMessageQueueKey(key)?.runtimeKey !== previousRuntimeKey) sendingIds[key] = ids;
                            }
                            return { queuedMessages, sendingIds };
                        });
                    },
                };
            },
            {
                name: 'message-queue-store',
                version: 3,
                storage: createDeferredSafeJSONStorage<PersistedQueueStore>({ mergeWithStored: mergeQueuesWithStored }),
                partialize: (state): PersistedQueueStore => ({
                    queuedMessages: Object.fromEntries(
                        Object.entries(state.queuedMessages).filter(([key]) => {
                            const runtimeKey = parseMessageQueueKey(key)?.runtimeKey;
                            return !runtimeKey || !serverOwnedRuntimeKeys.has(runtimeKey);
                        }),
                    ),
                    quarantinedLegacyMessages: state.quarantinedLegacyMessages,
                    followUpBehavior: state.followUpBehavior,
                }),
                migrate: migrateMessageQueueState,
            }
        ),
        {
            name: 'message-queue-store',
        }
    )
);

flushedQueues = useMessageQueueStore.getState().queuedMessages;

export const messageQueueUpdatedEventSchema = z.object({
    type: z.literal('openchamber:message-queue.updated'),
    properties: z.object({ revision: z.number(), session: serverSessionSchema, spaceId: z.string().optional() }),
});

export type MessageQueueUpdatedEvent = z.infer<typeof messageQueueUpdatedEventSchema>;

export const applyMessageQueueUpdatedEvent = (payload: SyncEvent | MessageQueueUpdatedEvent, expectedRuntimeKey: string): void => {
    if (!isServerOwnedMessageQueue()) return;
    const parsed = messageQueueUpdatedEventSchema.safeParse(payload);
    if (!parsed.success) return;
    const { session, revision, spaceId } = parsed.data.properties;
    useMessageQueueStore.getState().applyServerSession(session, revision, expectedRuntimeKey, spaceId ?? '');
};
