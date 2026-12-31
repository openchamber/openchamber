import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { createDeltaCoalescer, DELTA_COALESCE_WINDOW_MS } from './delta-coalescer.js';
import { createDeltaVisibility } from './delta-visibility.js';
import { serializeMessageStreamWsEvent } from './protocol.js';
import { createReplayRing } from './replay-ring.js';
import { translateWireEvent } from './translate-v2.js';
import { createTurnBoundaryOrder } from './turn-boundary-order.js';
import { createUpstreamSseReader } from './upstream-reader.js';
import type { GlobalStreamEvent, GlobalStreamStatus, createGlobalMessageStreamHub as Create } from '../../../contracts/lib/event-stream/global-hub.js';
import type { RingEntry } from '../../../contracts/lib/event-stream/replay-ring.js';
import type { StreamEvent } from './contracts.js';

type Subscriber<T> = (payload: T) => void | Promise<void>;
type Route = Pick<GlobalStreamEvent, 'eventId' | 'directory' | 'nodeId' | 'spaceId'>;
type Replay = {
  previous: boolean; epoch: number; prefix: string; start: string; base: number; sequence: number;
  evicted: number; gaps: Map<string, number>; latest: string | undefined;
  host: ReturnType<typeof createReplayRing<RingEntry>>;
  remote: ReturnType<typeof createReplayRing<RingEntry & { owner: string }>>;
};
const evicted = binding<(state: Replay, item: RingEntry) => void>('core.hubEvicted');
const connect = binding<(state: Replay) => void>('core.hubConnect');
const route = binding<(state: Replay, envelope: StreamEvent['envelope']) => Route>('core.hubRoute');
const compare = (a: RingEntry, b: RingEntry) => a.sequence - b.sequence;
const after = binding<(state: Replay, id: string, scoped: boolean, serialize: typeof serializeMessageStreamWsEvent,
  measure: typeof Buffer.byteLength, generated: RegExp, compareEntries: typeof compare) => RingEntry[] | null>('core.hubAfter');

function deliver<T>(kind: string, listener: Subscriber<T>, value: T) {
  const warn = (error: unknown) => console.warn(`Global message stream ${kind} subscriber failed:`, error);
  try {
    const task = listener(value);
    if (task && typeof task.catch === 'function') task.catch(warn);
  } catch (error) { warn(error); }
}

export const createGlobalMessageStreamHub: typeof Create = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch, upstreamStallTimeoutMs, upstreamReconnectDelayMs,
  replayLimit = 2048, replayByteLimit = 8388608, deltaCoalesceWindowMs = DELTA_COALESCE_WINDOW_MS,
  isHiddenPayload = () => false, admitPayload = payload => [payload],
}) => {
  if (![replayLimit, replayByteLimit].every(value => Number.isSafeInteger(value) && value >= 0)) {
    throw new RangeError('Replay limits must be nonnegative safe integers');
  }
  const observers = new Set<Subscriber<GlobalStreamEvent>>();
  const remotes = new Set<Subscriber<GlobalStreamEvent>>();
  const listeners = new Set<Subscriber<GlobalStreamStatus>>();
  const stale = createTurnBoundaryOrder();
  const visible = createDeltaVisibility();
  const prefix = `oc-${randomUUID().slice(0, 8)}-`;
  const discard = (item: RingEntry) => evicted(state, item);
  const state = {
    previous: false, epoch: 0, prefix, start: `${prefix}start-0`, base: 0, sequence: 0, evicted: 0,
    gaps: new Map<string, number>(), latest: undefined as string | undefined,
    host: createReplayRing<RingEntry>(replayLimit, replayByteLimit, discard),
    remote: createReplayRing<RingEntry & { owner: string }>(Math.min(replayLimit, 512), Math.min(replayByteLimit, 2097152), discard),
  };
  let reader: ReturnType<typeof createUpstreamSseReader> | undefined;
  let controller: AbortController | undefined;
  let connected = false;
  let seen = false;
  function status(change: GlobalStreamStatus) {
    for (const listener of [...listeners]) deliver('status', listener, change);
  }
  function commit({ payload, envelope }: StreamEvent) {
    const details = route(state, envelope);
    const sequence = state.sequence;
    const { eventId, directory, nodeId, spaceId } = details;
    const visibility = visible(payload);
    const serializedFrame = serializeMessageStreamWsEvent(payload, { directory, eventId });
    const entry = { eventId, serializedFrame, sequence, bytes: Buffer.byteLength(serializedFrame) };
    const owner = nodeId ? `node:${nodeId}` : spaceId ? `space:${spaceId}` : null;
    if (owner) state.remote.push({ ...entry, owner });
    else state.host.push(entry);
    let translated: ReturnType<typeof translateWireEvent> | undefined;
    const event: GlobalStreamEvent = {
      envelope, payload, ...details, visibility,
      serialize: () => serializedFrame,
      translated: () => translated ??= translateWireEvent(payload),
    };
    for (const subscriber of [...observers]) {
      if (!owner || remotes.has(subscriber)) deliver('event', subscriber, event);
    }
  }
  const queue = createDeltaCoalescer({ emit: commit, windowMs: deltaCoalesceWindowMs });
  function start() {
    if (reader) return;
    const connection = new AbortController();
    controller = connection;
    let buildUrlFailed = false;
    reader = createUpstreamSseReader({
      signal: connection.signal, fetchImpl, stallTimeoutMs: upstreamStallTimeoutMs, reconnectDelayMs: upstreamReconnectDelayMs,
      getHeaders: getOpenCodeAuthHeaders,
      buildUrl() {
        buildUrlFailed = false;
        try { return new URL(buildOpenCodeUrl('/api/event', '')); }
        catch { buildUrlFailed = true; throw new Error('OpenCode service unavailable'); }
      },
      onConnect() {
        if (controller !== connection) return;
        connected = seen = true;
        connect(state);
        status({ type: 'connect' });
      },
      onDisconnect({ reason }) {
        if (controller !== connection) return;
        connected = false;
        status({ type: 'disconnect', reason });
      },
      onEvent(event) {
        if (controller !== connection || isHiddenPayload(event.payload) || stale(event.payload)) return;
        const { directory, spaceId, nodeId } = event.envelope;
        for (const payload of admitPayload(event.payload)) {
          queue.push(payload === event.payload ? event : { payload, envelope: { directory, spaceId: spaceId ?? null, nodeId: nodeId ?? null } });
        }
      },
      onError(error) {
        if (controller === connection && !connection.signal.aborted) status({ type: seen ? 'error' : 'initial-error', error, buildUrlFailed });
      },
    });
    void reader.start();
  }
  return {
    start,
    stop() {
      const current = controller;
      controller = undefined;
      connected = false;
      queue.flush();
      reader?.stop();
      current?.abort();
      reader = undefined;
      seen = false;
    },
    isHiddenPayload,
    isConnected: () => connected,
    hasConnected: () => seen,
    subscribeEvent(listener, { remotes: remote = false, spaces = false } = {}) {
      observers.add(listener);
      if (remote || spaces) remotes.add(listener);
      return () => { observers.delete(listener); remotes.delete(listener); };
    },
    subscribeStatus(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    injectEvent({ payload, directory, spaceId = null, nodeId = null }) {
      if (!stale(payload)) queue.push({ envelope: { directory, spaceId, nodeId }, payload });
    },
    flushPending: queue.flush,
    cursor: () => state.latest ?? state.start,
    replayAfter: (id, scoped = false) => after(state, id, scoped, serializeMessageStreamWsEvent, Buffer.byteLength, /^\d{12}$/, compare),
  };
};
