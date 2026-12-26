import { randomUUID } from 'node:crypto';

import { createUpstreamSseReader } from './upstream-reader.js';
import { serializeMessageStreamWsEvent } from './protocol.js';
import { translateWireEvent } from './translate-v2.js';
import { createDeltaCoalescer, DELTA_COALESCE_WINDOW_MS } from './delta-coalescer.js';
import { createDeltaVisibility, type DeltaVisibility } from './delta-visibility.js';
import { createTurnBoundaryOrder } from './turn-boundary-order.js';
import { createReplayRing, type RingEntry } from './replay-ring.js';
import type { JsonValue, StreamEvent, UpstreamConnection } from './contracts.js';
import type { UpstreamDisconnect, UpstreamError } from './upstream-reader.js';
import type { TranslatedEvent } from './translate-v2.js';

interface HubOptions extends UpstreamConnection {
  replayLimit?: number;
  replayByteLimit?: number;
  deltaCoalesceWindowMs?: number;
  isHiddenPayload?: (payload: JsonValue) => boolean;
  admitPayload?: (payload: JsonValue) => JsonValue[];
}

export interface ReplayEntry {
  eventId: string;
  serializedFrame: string;
  bytes: number;
}

export interface GlobalStreamEvent extends StreamEvent {
  directory: string;
  eventId: string;
  spaceId: string | null;
  nodeId: string | null;
  visibility: DeltaVisibility;
  serialize: () => string;
  translated: () => TranslatedEvent[];
}

export type GlobalStreamStatus =
  | { type: 'connect' }
  | { type: 'disconnect'; reason: UpstreamDisconnect['reason'] }
  | { type: 'error' | 'initial-error'; error: UpstreamError; buildUrlFailed: boolean };

type Subscriber<T> = ((event: T) => void) | ((event: T) => Promise<void>);

const hasRejectionHandler = (value: unknown): value is Pick<Promise<void>, 'catch'> =>
  value !== null && (typeof value === 'object' || typeof value === 'function')
  && 'catch' in value && typeof value.catch === 'function';

const MESSAGE_STREAM_GLOBAL_REPLAY_LIMIT = 2048;
const MESSAGE_STREAM_GLOBAL_REPLAY_BYTES = 8 * 1024 * 1024;

export function createGlobalMessageStreamHub({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  fetchImpl = fetch,
  upstreamStallTimeoutMs,
  upstreamReconnectDelayMs,
  replayLimit = MESSAGE_STREAM_GLOBAL_REPLAY_LIMIT,
  replayByteLimit = MESSAGE_STREAM_GLOBAL_REPLAY_BYTES,
  deltaCoalesceWindowMs = DELTA_COALESCE_WINDOW_MS,
  isHiddenPayload = () => false,
  admitPayload = (payload) => [payload],
}: HubOptions) {
  if (!Number.isSafeInteger(replayLimit) || replayLimit < 0 || !Number.isSafeInteger(replayByteLimit) || replayByteLimit < 0) {
    throw new RangeError('Replay limits must be nonnegative safe integers');
  }
  const eventSubscribers = new Set<Subscriber<GlobalStreamEvent>>();
  const remoteSubscribers = new Set<Subscriber<GlobalStreamEvent>>();
  const statusSubscribers = new Set<Subscriber<GlobalStreamStatus>>();
  let hostEvictedThrough = 0;
  const replay = createReplayRing<RingEntry>(replayLimit, replayByteLimit, entry => { hostEvictedThrough = Math.max(hostEvictedThrough, entry.sequence); });
  const remoteGaps = new Map<string, number>();
  const remoteReplay = createReplayRing<RingEntry & { owner: string }>(Math.min(replayLimit, 512), Math.min(replayByteLimit, 2 * 1024 * 1024), entry => {
    remoteGaps.set(entry.owner, entry.sequence);
    if (remoteGaps.size > 256) {
      hostEvictedThrough = Math.max(hostEvictedThrough, entry.sequence);
      remoteGaps.clear();
    }
  });
  const isStaleTurnBoundary = createTurnBoundaryOrder();
  const visibilityOf = createDeltaVisibility();
  let latestEventId: string | undefined;
  let upstreamConnectedBefore = false;
  const replayIdPrefix = `oc-${randomUUID().slice(0, 8)}-`;
  let replaySequence = 0;
  let replayEpoch = 0;
  let replayStartId = `${replayIdPrefix}start-${replayEpoch}`;
  let epochStart = 0;

  let controller: AbortController | null = null;
  let reader: ReturnType<typeof createUpstreamSseReader> | null = null;
  let connected = false;
  let everConnected = false;
  let readerGeneration = 0;
  let buildUrlFailed = false;

  const notifySubscriber = <T>(kind: 'event' | 'status', subscriber: Subscriber<T>, payload: T) => {
    try {
      const result = subscriber(payload);
      if (result && hasRejectionHandler(result)) {
        result.catch((error) => {
          console.warn(`Global message stream ${kind} subscriber failed:`, error);
        });
      }
    } catch (error) {
      console.warn(`Global message stream ${kind} subscriber failed:`, error);
    }
  };

  const notifyStatus = (status: GlobalStreamStatus) => {
    for (const subscriber of Array.from(statusSubscribers)) {
      notifySubscriber('status', subscriber, status);
    }
  };

  const normalizeEvent = ({ envelope, payload }: StreamEvent): GlobalStreamEvent => {
    const directory =
      envelope?.directory && envelope.directory.length > 0 ? envelope.directory : 'global';
    const eventId = envelope?.eventId && envelope.eventId.length > 0
      ? envelope.eventId
      : `${replayIdPrefix}${String(replaySequence).padStart(12, '0')}`;
    const spaceId = envelope?.spaceId && envelope.spaceId.length > 0 ? envelope.spaceId : null;
    const nodeId = envelope?.nodeId && envelope.nodeId.length > 0 ? envelope.nodeId : null;
    let serializedFrame: string | undefined;
    let translated: TranslatedEvent[] | undefined;
    return {
      envelope,
      payload,
      directory,
      eventId,
      spaceId,
      nodeId,
      visibility: visibilityOf(payload),
      serialize() {
        serializedFrame ??= serializeMessageStreamWsEvent(payload, { directory, eventId });
        return serializedFrame;
      },
      translated() {
        translated ??= translateWireEvent(payload);
        return translated;
      },
    };
  };

  const commitEvent = (event: StreamEvent) => {
    const sequence = ++replaySequence;
    const normalized = normalizeEvent(event);
    latestEventId = normalized.eventId;
    const serializedFrame = normalized.serialize();
    const bytes = Buffer.byteLength(serializedFrame);
    const entry = { eventId: normalized.eventId, serializedFrame, bytes, sequence };
    if (normalized.nodeId) remoteReplay.push({ ...entry, owner: `node:${normalized.nodeId}` });
    else if (normalized.spaceId) remoteReplay.push({ ...entry, owner: `space:${normalized.spaceId}` });
    else replay.push(entry);

    for (const subscriber of Array.from(eventSubscribers)) {
      if ((normalized.spaceId !== null || normalized.nodeId !== null) && !remoteSubscribers.has(subscriber)) continue;
      notifySubscriber('event', subscriber, normalized);
    }
  };

  const coalescer = createDeltaCoalescer({ emit: commitEvent, windowMs: deltaCoalesceWindowMs });

  const start = () => {
    if (reader) {
      return;
    }

    const generation = ++readerGeneration;
    const isCurrentReader = () => generation === readerGeneration;
    controller = new AbortController();
    reader = createUpstreamSseReader({
      signal: controller.signal,
      stallTimeoutMs: upstreamStallTimeoutMs,
      reconnectDelayMs: upstreamReconnectDelayMs,
      fetchImpl,
      buildUrl: () => {
        buildUrlFailed = false;
        try {
          return new URL(buildOpenCodeUrl('/api/event', ''));
        } catch {
          buildUrlFailed = true;
          throw new Error('OpenCode service unavailable');
        }
      },
      getHeaders: getOpenCodeAuthHeaders,
      onConnect() {
        if (!isCurrentReader()) return;
        connected = true;
        everConnected = true;
        if (upstreamConnectedBefore) {
          replay.clear();
          remoteReplay.clear();
          remoteGaps.clear();
          epochStart = replaySequence;
          hostEvictedThrough = epochStart;
          latestEventId = undefined;
          replayStartId = `${replayIdPrefix}start-${++replayEpoch}`;
        }
        upstreamConnectedBefore = true;
        notifyStatus({ type: 'connect' });
      },
      onDisconnect({ reason }) {
        if (!isCurrentReader()) return;
        connected = false;
        notifyStatus({ type: 'disconnect', reason });
      },
      onEvent(event) {
        if (!isCurrentReader()) return;
        if (isHiddenPayload(event?.payload) || isStaleTurnBoundary(event.payload)) return;
        for (const payload of admitPayload(event.payload)) {
          coalescer.push(payload === event.payload ? event : { envelope: { directory: event.envelope.directory, spaceId: event.envelope.spaceId ?? null, nodeId: event.envelope.nodeId ?? null }, payload });
        }
      },
      onError(error) {
        if (!isCurrentReader() || controller?.signal.aborted) {
          return;
        }

        notifyStatus({
          type: everConnected ? 'error' : 'initial-error',
          error,
          buildUrlFailed,
        });
      },
    });

    void reader.start();
  };

  const stop = () => {
    readerGeneration += 1;
    connected = false;
    coalescer.flush();
    reader?.stop();
    if (controller && !controller.signal.aborted) {
      controller.abort();
    }
    reader = null;
    controller = null;
    everConnected = false;
    buildUrlFailed = false;
  };

  return {
    start,
    stop,
    isConnected() {
      return connected;
    },
    isHiddenPayload,
    hasConnected() {
      return everConnected;
    },
    subscribeEvent(subscriber: Subscriber<GlobalStreamEvent>, { remotes = false, spaces = false }: { remotes?: boolean; spaces?: boolean } = {}) {
      eventSubscribers.add(subscriber);
      if (remotes || spaces) remoteSubscribers.add(subscriber);
      return () => {
        eventSubscribers.delete(subscriber);
        remoteSubscribers.delete(subscriber);
      };
    },
    injectEvent({ payload, directory, spaceId = null, nodeId = null }: { payload: JsonValue; directory: string; spaceId?: string | null; nodeId?: string | null }) {
      if (isStaleTurnBoundary(payload)) return;
      coalescer.push({ envelope: { directory, spaceId, nodeId }, payload });
    },
    subscribeStatus(subscriber: Subscriber<GlobalStreamStatus>) {
      statusSubscribers.add(subscriber);
      return () => {
        statusSubscribers.delete(subscriber);
      };
    },
    flushPending() {
      coalescer.flush();
    },
    cursor() {
      return latestEventId ?? replayStartId;
    },
    replayAfter(eventId: string, scopedGaps = false) {
      if (!eventId) {
        return [];
      }
      if (eventId === latestEventId) return [];
      const entries = [...replay.entries(), ...remoteReplay.entries()];
      const generated = eventId.startsWith(replayIdPrefix) ? eventId.slice(replayIdPrefix.length) : '';
      const sequence = eventId === replayStartId ? epochStart
        : /^\d{12}$/.test(generated) && Number(generated) > epochStart ? Number(generated)
        : entries.find(entry => entry.eventId === eventId)?.sequence;
      if (sequence === undefined || sequence < hostEvictedThrough || sequence > replaySequence) return null;
      const tail = entries.filter(entry => entry.sequence > sequence).sort((a, b) => a.sequence - b.sequence);
      for (const [owner, lostThrough] of remoteGaps) {
        if (lostThrough <= sequence) continue;
        if (!scopedGaps) return null;
        const [kind, id] = owner.split(':');
        const payload = kind === 'node'
          ? { type: 'openchamber:node-stream', properties: { nodeId: id, state: 'gap', wasReady: true } }
          : { type: 'openchamber:space-stream', properties: { spaceId: id, status: 'gap', wasReady: true } };
        const serializedFrame = serializeMessageStreamWsEvent(payload, { directory: 'global' });
        tail.unshift({ eventId: '', serializedFrame, bytes: Buffer.byteLength(serializedFrame), sequence: lostThrough });
      }
      if (latestEventId && tail.length && tail.at(-1)?.eventId !== latestEventId) {
        const serializedFrame = serializeMessageStreamWsEvent({ type: 'openchamber:replay-cursor' }, { eventId: latestEventId });
        tail.push({ eventId: latestEventId, serializedFrame, bytes: Buffer.byteLength(serializedFrame), sequence: replaySequence });
      }
      return tail;
    },
  };
}

export type GlobalMessageStreamHub = ReturnType<typeof createGlobalMessageStreamHub>;
