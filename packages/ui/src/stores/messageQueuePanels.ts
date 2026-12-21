import { z } from 'zod';
import type { MessageIds, SlashRoute } from '@/sync/send-message-options';

const idsOf = (queue: ReadonlyArray<{ id: string }>): Set<string> => new Set(queue.map((message) => message.id));

export const mergeStoredQueue = <T extends { id: string }>(stored: Record<string, T[]>, key: string, base: T[] = [], mine: T[] = []): void => {
    const theirs = stored[key] ?? [];
    const baseIds = idsOf(base);
    const mineIds = idsOf(mine);
    const theirIds = idsOf(theirs);
    const queue = [
        ...mine.filter((message) => theirIds.has(message.id) || !baseIds.has(message.id)),
        ...theirs.filter((message) => !baseIds.has(message.id) && !mineIds.has(message.id)),
    ];
    if (queue.length > 0) stored[key] = queue;
    else delete stored[key];
};

const DELIVERIES_KEY = 'openchamber.queuedDeliveries.v1';
const ATTEMPT_LOCK_PREFIX = `${DELIVERIES_KEY}:attempt:`;
const SETTLED_KEPT = 1000;
const STALE_DISPATCH_MS = 60_000;
const ID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const routeSchema = z.union([z.object({ kind: z.literal('command'), name: z.string() }), z.object({ kind: z.literal('skill'), name: z.string() }), z.object({ kind: z.literal('prompt') })]);
const claimSchema = z.object({
    state: z.enum(['queued', 'claimed', 'dispatched', 'uncertain']),
    since: z.number(),
    at: z.number().optional(),
    key: z.string().optional(),
    route: routeSchema.optional(),
    destination: z.string().nullable().optional(),
});
const deliveriesSchema = z.object({ floor: z.number(), live: z.record(z.string(), claimSchema), settled: z.array(z.string()) });
type Deliveries = z.infer<typeof deliveriesSchema>;
type Claim = z.infer<typeof claimSchema>;

type QueuedSendOutcome = 'delivered' | 'failed' | 'uncertain';
type QueuedDeliveryClaim =
    | { kind: 'send'; ids: MessageIds; route: SlashRoute; dispatched: () => Promise<void>; settle: (outcome: QueuedSendOutcome) => Promise<void> }
    | { kind: 'delivered' }
    | { kind: 'held' }
    | { kind: 'busy' }
    | { kind: 'attempting' };
type ClaimOptions = { resolveRoute: () => Promise<SlashRoute>; isIdle: () => boolean };

const base62 = (value: number, length: number): string => Array.from({ length }, (_, index) => ID_CHARS[Math.floor(value / 62 ** (length - 1 - index)) % 62]).join('');

const hashOf = (text: string): number => Array.from(text).reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5);

const messageIdAt = (at: number, counter: number, suffix: string): string =>
    `msg_${(BigInt(at) * BigInt(0x1000) + BigInt(counter)).toString(16).padStart(12, '0').slice(-12)}${suffix}`;

const messageIdsOf = (at: number, key: string): MessageIds => ({
    message: messageIdAt(at, 0xfff, key),
    context: (index) => messageIdAt(at, index + 1, key),
    skillInstruction: (names) => messageIdAt(at, 0xffe, `${key.slice(0, 8)}${base62(hashOf([...names].sort().join('\n')), 6)}`),
});

const queuedTimeOf = (queuedId: string): number | null => {
    const time = /^queued-(\d+)-/.exec(queuedId)?.[1];
    return time === undefined ? null : Number(time);
};

const readDeliveries = (): Deliveries => {
    const stored = window.localStorage.getItem(DELIVERIES_KEY);
    return stored === null ? { floor: 0, live: {}, settled: [] } : deliveriesSchema.parse(JSON.parse(stored));
};

const writeDeliveries = (deliveries: Deliveries): void => {
    const evicted = deliveries.settled.slice(0, Math.max(0, deliveries.settled.length - SETTLED_KEPT));
    const floor = evicted.reduce((highest, id) => Math.max(highest, queuedTimeOf(id) ?? 0), deliveries.floor);
    window.localStorage.setItem(DELIVERIES_KEY, JSON.stringify({ floor, live: deliveries.live, settled: deliveries.settled.slice(evicted.length) }));
};

const isSettled = (deliveries: Deliveries, queuedId: string): boolean => {
    if (deliveries.settled.includes(queuedId)) return true;
    const time = queuedTimeOf(queuedId);
    return !deliveries.live[queuedId] && time !== null && time <= deliveries.floor;
};

const settle = (deliveries: Deliveries, queuedIds: readonly string[]): void => {
    for (const id of queuedIds) {
        delete deliveries.live[id];
        if (!deliveries.settled.includes(id)) deliveries.settled.push(id);
    }
};

const withDeliveriesLock = <T,>(run: () => T): Promise<T> => {
    const locks = globalThis.navigator?.locks;
    if (!locks) return Promise.reject(new Error('Web Locks are unavailable, so a queued message cannot be claimed.'));
    return locks.request(DELIVERIES_KEY, run);
};

const holdAttemptLock = (queuedId: string): Promise<(() => Promise<void>) | null> => {
    const locks = globalThis.navigator?.locks;
    if (!locks) return Promise.reject(new Error('Web Locks are unavailable, so a queued message cannot be claimed.'));
    return new Promise((resolve, reject) => {
        const held: Promise<void> = locks.request(`${ATTEMPT_LOCK_PREFIX}${queuedId}`, { ifAvailable: true }, (lock) => {
            if (!lock) {
                resolve(null);
                return undefined;
            }
            return new Promise<void>((release) => resolve(() => {
                release();
                return held;
            }));
        });
        held.catch(reject);
    });
};

export const withQueueEditLock = async <T,>(id: string, take: () => Promise<T>): Promise<T | null> => {
    const locks = globalThis.navigator?.locks;
    if (!locks) return take();
    return locks.request(`${ATTEMPT_LOCK_PREFIX}${id}`, { ifAvailable: true }, (lock) => lock ? take() : null);
};

export const createManualQueueSend = () => {
    const releases: Array<() => Promise<void>> = [];
    let confirmation: Promise<void> | undefined;
    return {
        reserve: async (id: string) => {
            const release = await holdAttemptLock(id).catch(console.warn);
            if (release) releases.push(release);
            return release !== null;
        },
        confirmed: (ids: string[]) => { confirmation = markQueuedSentByHand(ids).catch(console.warn); },
        release: async () => {
            await confirmation;
            await Promise.all(releases.map((release) => release()));
        },
    };
};

type Stop = { kind: 'delivered' } | { kind: 'held'; destination?: string } | { kind: 'busy' };

const decide = (deliveries: Deliveries, queuedId: string, isIdle: () => boolean): Stop | { kind: 'proceed' } => {
    if (isSettled(deliveries, queuedId)) return { kind: 'delivered' };
    const claim = deliveries.live[queuedId];
    if (claim?.state === 'uncertain') return { kind: 'held', destination: claim.destination ?? undefined };
    if (claim?.state === 'dispatched') {
        deliveries.live[queuedId] = { ...claim, state: 'uncertain', since: Date.now() };
        writeDeliveries(deliveries);
        return { kind: 'held', destination: claim.destination ?? undefined };
    }
    if (!isIdle()) return { kind: 'busy' };
    return { kind: 'proceed' };
};

export type ReservedQueueTransfer = {
    kind: 'reserved';
    release: () => Promise<void>;
    setDestination: (sessionId: string) => Promise<void>;
};

export const reserveQueuedTransfer = async (queuedId: string, canTransfer: () => boolean): Promise<ReservedQueueTransfer | Stop | { kind: 'attempting' }> => {
    const release = await holdAttemptLock(queuedId);
    if (!release) return { kind: 'attempting' };
    let reserved = false;
    try {
        const decision = await withDeliveriesLock(() => {
            const deliveries = readDeliveries();
            const result = decide(deliveries, queuedId, canTransfer);
            if (result.kind !== 'proceed') return result;
            deliveries.live[queuedId] = { state: 'dispatched', since: Date.now(), destination: null };
            writeDeliveries(deliveries);
            return result;
        });
        if (decision.kind !== 'proceed') return decision;
        reserved = true;
        const setDestination = (sessionId: string) => withDeliveriesLock(() => {
            const deliveries = readDeliveries();
            const claim = deliveries.live[queuedId];
            if (claim?.state !== 'dispatched') throw new Error('Queued transfer is no longer reserved');
            claim.destination = sessionId;
            writeDeliveries(deliveries);
        });
        return { kind: 'reserved', release, setDestination };
    } finally {
        if (!reserved) await release();
    }
};

const keptRoute = (claimed: SlashRoute, fresh: SlashRoute): SlashRoute => (claimed.kind === 'prompt' && fresh.kind === 'skill' ? fresh : claimed);

const recordOutcome = (queuedId: string, state: Exclude<Claim['state'], 'queued'> | 'delivered'): Promise<void> => withDeliveriesLock(() => {
    const deliveries = readDeliveries();
    const claim = deliveries.live[queuedId];
    if (!claim || isSettled(deliveries, queuedId)) return;
    if (state === 'delivered') settle(deliveries, [queuedId]);
    else deliveries.live[queuedId] = { ...claim, state, since: Date.now() };
    writeDeliveries(deliveries);
});

export const claimQueuedDelivery = async (queuedId: string, options: ClaimOptions): Promise<QueuedDeliveryClaim> => {
    const release = await holdAttemptLock(queuedId);
    if (!release) {
        return withDeliveriesLock(() => {
            const deliveries = readDeliveries();
            if (isSettled(deliveries, queuedId)) return { kind: 'delivered' };
            const claim = deliveries.live[queuedId];
            const stale = claim?.state === 'dispatched' && Date.now() - claim.since > STALE_DISPATCH_MS;
            return claim?.state === 'uncertain' || stale ? { kind: 'held' } : { kind: 'attempting' };
        });
    }
    let handedOver = false;
    try {
        const first = await withDeliveriesLock(() => {
            const deliveries = readDeliveries();
            return { decision: decide(deliveries, queuedId, options.isIdle), route: deliveries.live[queuedId]?.route };
        });
        if (first.decision.kind !== 'proceed') return first.decision;
        const claimedRoute = first.route;
        const fresh = claimedRoute ? await options.resolveRoute().catch(() => claimedRoute) : await options.resolveRoute();
        const claimed = await withDeliveriesLock((): Stop | { kind: 'send'; ids: MessageIds; route: SlashRoute } => {
            const deliveries = readDeliveries();
            const again = decide(deliveries, queuedId, options.isIdle);
            if (again.kind !== 'proceed') return again;
            const prior = deliveries.live[queuedId];
            const route = prior?.route ? keptRoute(prior.route, fresh) : fresh;
            const at = prior?.at ?? Date.now();
            const key = prior?.key ?? Array.from(crypto.getRandomValues(new Uint8Array(14)), (byte) => ID_CHARS[byte % ID_CHARS.length]).join('');
            deliveries.live[queuedId] = { state: 'claimed', since: Date.now(), at, key, route };
            writeDeliveries(deliveries);
            return { kind: 'send', ids: messageIdsOf(at, key), route };
        });
        if (claimed.kind !== 'send') return claimed;
        handedOver = true;
        return {
            ...claimed,
            dispatched: () => recordOutcome(queuedId, 'dispatched'),
            settle: (outcome) => recordOutcome(queuedId, outcome === 'failed' ? 'claimed' : outcome).finally(release),
        };
    } finally {
        if (!handedOver) await release();
    }
};

export const registerQueuedDeliveries = (queuedIds: readonly string[]): Promise<void> => withDeliveriesLock(() => {
    const deliveries = readDeliveries();
    const fresh = queuedIds.filter((id) => !deliveries.live[id] && !isSettled(deliveries, id));
    if (fresh.length === 0) return;
    for (const id of fresh) deliveries.live[id] = { state: 'queued', since: Date.now() };
    writeDeliveries(deliveries);
});

const settleQueuedDeliveries = (queuedIds: readonly string[]): Promise<void> => withDeliveriesLock(() => {
    const deliveries = readDeliveries();
    settle(deliveries, queuedIds);
    writeDeliveries(deliveries);
});

export const markQueuedSentByHand = (queuedIds: readonly string[]): Promise<void> => settleQueuedDeliveries(queuedIds);

export const retireQueuedRows = (queuedIds: readonly string[]): void => {
    if (queuedIds.length > 0) void settleQueuedDeliveries(queuedIds).catch(console.warn);
};

export const isQueuedDelivered = (queuedId: string): boolean => {
    try {
        return isSettled(readDeliveries(), queuedId);
    } catch {
        return false;
    }
};

export const canTakeQueuedMessage = (queuedId: string, explicit: boolean): boolean => {
    if (explicit) return !isQueuedDelivered(queuedId);
    const deliveries = readDeliveries();
    return !isSettled(deliveries, queuedId) && deliveries.live[queuedId]?.destination === undefined;
};
