import { hostTurnStart, type SessionTurnStart, type SyncEvent } from '@/lib/opencode/events';
import { opencodeClient } from '@/lib/opencode/client';
import { hostSessionStatusSnapshotSchema, type HostSessionStatusSnapshot } from '@/lib/opencode/session-status';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getAllSyncSessionMap } from './sync-refs';
import { traitsOf } from '@/lib/locations/traits';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { applyGlobalSessionStatusEvents, hasRunningBackgroundWork, useGlobalSessionStatusStore, watchGlobalSessionStatusWrites } from './global-session-status';
import { readHostBlockingRequestsSnapshot, type HostBlockingSnapshotScope } from './global-blocking-requests';
import { applyHostTurnStarts, needsHostTurnStarts } from './session-activity-timing';
import { seedSessionContextFromHost, sessionContextRevision } from './session-live-work';
import { getIndexedChildDirectory, onceChildLinksLoad } from './session-children-window';

export const HOST_STATUS_SEED_MAX_AGE_MS = 30 * 60_000;

type SeedDependencies = {
  isKnown: (sessionId: string) => boolean;
  resolveDirectory: (sessionId: string) => string | null;
};

export const buildHostStatusSeedEvents = (
  snapshot: HostSessionStatusSnapshot,
  deps: SeedDependencies,
  maxAgeMs = HOST_STATUS_SEED_MAX_AGE_MS,
): Map<string, SyncEvent[]> => {
  const eventsByDirectory = new Map<string, SyncEvent[]>();
  for (const [sessionId, entry] of Object.entries(snapshot.sessions)) {
    if (entry.status !== 'busy' && entry.status !== 'retry') continue;
    if (snapshot.serverTime - entry.lastUpdateAt > maxAgeMs) continue;
    if (deps.isKnown(sessionId)) continue;
    const directory = deps.resolveDirectory(sessionId);
    if (!directory) continue;
    const events = eventsByDirectory.get(directory) ?? [];
    events.push({ type: 'session.status', properties: { sessionID: sessionId, status: { type: 'busy' } } });
    eventsByDirectory.set(directory, events);
  }
  return eventsByDirectory;
};

export const buildHostTurnStarts = (
  snapshot: HostSessionStatusSnapshot,
  isHeldHere: (sessionId: string) => boolean,
): Map<string, SessionTurnStart> => {
  const starts = new Map<string, SessionTurnStart>();
  for (const [sessionId, entry] of Object.entries(snapshot.sessions)) {
    if (entry.turnStartedAt === undefined) continue;
    const running = entry.status === 'busy' || entry.status === 'retry';
    if (!running && !isHeldHere(sessionId)) continue;
    starts.set(sessionId, hostTurnStart(entry.turnStartedAt, snapshot.serverTime));
  }
  return starts;
};

const isHeldHere = (sessionId: string, activeSessionIds: ReadonlySet<string>): boolean => (
  !activeSessionIds.has(sessionId) && hasRunningBackgroundWork(sessionId, activeSessionIds)
);

let inFlight: { runtimeKey: string; promise: Promise<void>; scoped: boolean; readAgain: HostBlockingSnapshotScope | null } | null = null;

export const reseedGlobalSessionStatusFromHost = (nodeId?: string): Promise<void> => {
  return reseedHostStatuses(nodeId ? { all: false, machines: new Set([nodeId]) } : { all: true, machines: new Set() });
};

export const reseedHostStatuses = (scope: HostBlockingSnapshotScope): Promise<void> => {
  if (!inFlight || inFlight.runtimeKey !== getRuntimeKey()) {
    return seedGlobalSessionStatusFromHost(undefined, scope);
  }
  inFlight.readAgain ??= { all: false, machines: new Set() };
  for (const id of scope.machines) inFlight.readAgain.machines.add(id);
  inFlight.readAgain.all ||= scope.all;
  return inFlight.promise;
};

const readHostSnapshot = (machines?: ReadonlySet<string>) => opencodeClient.getHostSessionStatusSnapshot(machines);

const takeBootSnapshot = (): HostSessionStatusSnapshot | null => {
  const boot = globalThis.window?.__OPENCHAMBER_TAKE_BOOT_SESSION_STATUS__?.();
  if (!boot) return null;
  const parsed = hostSessionStatusSnapshotSchema.safeParse(boot);
  return parsed.success && parsed.data.complete === true ? parsed.data : null;
};

export const BOOT_STATUS_MAX_AGE_MS = 10_000;
export const BOOT_SESSION_STATUS_READY_EVENT = 'openchamber:boot-session-status-ready';
export const BOOT_STATUS_ASK_MS = 15_000;

const resolveSeedDirectory = (sessionId: string): string | null => {
  const session = useGlobalSessionsStore.getState().entityById.get(sessionId);
  if (session) return resolveGlobalSessionDirectory(session);
  return getAllSyncSessionMap().get(sessionId)?.directory ?? null;
};

type BootStatusSeed = { apply: () => void; finish: () => Promise<void>; dispose: () => void };

const pushStatus = (eventsByDirectory: Map<string, SyncEvent[]>, directory: string, sessionID: string, type: 'busy' | 'idle') => {
  const events = eventsByDirectory.get(directory) ?? [];
  events.push({ type: 'session.status', properties: { sessionID, status: { type } } });
  eventsByDirectory.set(directory, events);
};

export const createBootStatusSeed = (now = Date.now, elapsed = () => performance.now()): BootStatusSeed => {
  const runtimeKey = getRuntimeKey();
  const startedAt = elapsed();
  const applied = new Map<string, string>();
  let writes: ReturnType<typeof watchGlobalSessionStatusWrites> | null = null;
  let boot: { serverTime: number; left: Set<string> } | null = null;
  let done = false;
  const fresh = (serverTime: number) => {
    const age = now() - serverTime;
    return age >= 0 && age <= BOOT_STATUS_MAX_AGE_MS;
  };
  const apply = (): void => {
    if (done) return;
    if (!boot) {
      if (elapsed() - startedAt > BOOT_STATUS_ASK_MS) {
        done = true;
        return;
      }
      const snapshot = takeBootSnapshot();
      if (!snapshot) return;
      const running = Object.entries(snapshot.sessions)
        .filter(([, entry]) => (entry.status === 'busy' || entry.status === 'retry') && snapshot.serverTime - entry.lastUpdateAt <= HOST_STATUS_SEED_MAX_AGE_MS)
        .map(([sessionId]) => sessionId);
      boot = { serverTime: snapshot.serverTime, left: new Set(running) };
    }
    if (!fresh(boot.serverTime) || getRuntimeKey() !== runtimeKey) {
      done = true;
      return;
    }
    const status = useGlobalSessionStatusStore.getState();
    const eventsByDirectory = new Map<string, SyncEvent[]>();
    for (const sessionId of [...boot.left]) {
      if (status.statusById.has(sessionId) || status.observedById.has(sessionId)) {
        boot.left.delete(sessionId);
        continue;
      }
      const directory = resolveSeedDirectory(sessionId);
      if (!directory) continue;
      boot.left.delete(sessionId);
      applied.set(sessionId, directory);
      pushStatus(eventsByDirectory, directory, sessionId, 'busy');
    }
    for (const [directory, payloads] of eventsByDirectory) applyGlobalSessionStatusEvents(directory, payloads);
    if (eventsByDirectory.size > 0) {
      writes ??= watchGlobalSessionStatusWrites();
      for (const payloads of eventsByDirectory.values()) {
        for (const payload of payloads) if (payload.type === 'session.status') writes.touched.delete(payload.properties.sessionID);
      }
    }
    if (boot.left.size === 0) done = true;
  };
  const settle = async (): Promise<void> => {
    if (applied.size === 0 || !writes) return;
    const watched = writes;
    try {
      const active = await opencodeClient.getActiveSessionStatuses();
      if (!active || getRuntimeKey() !== runtimeKey) return;
      const { statusById } = useGlobalSessionStatusStore.getState();
      const eventsByDirectory = new Map<string, SyncEvent[]>();
      for (const [sessionId, directory] of applied) {
        if (sessionId in active || watched.touched.has(sessionId) || !traitsOf(directory).hostStatusSeed) continue;
        if (statusById.get(sessionId)?.status.type !== 'busy') continue;
        pushStatus(eventsByDirectory, directory, sessionId, 'idle');
      }
      for (const [directory, payloads] of eventsByDirectory) applyGlobalSessionStatusEvents(directory, payloads);
    } finally {
      watched.stop();
    }
  };
  let settled: Promise<void> | null = null;
  return {
    apply,
    finish: () => {
      if (settled) return settled;
      apply();
      done = true;
      settled = settle();
      return settled;
    },
    dispose: () => {
      done = true;
      if (!settled) writes?.stop();
    },
  };
};

let cancelIndexRetry: (() => void) | null = null;

const resolvePendingDirectory = (sessionId: string): string | null => {
  const session = useGlobalSessionsStore.getState().entityById.get(sessionId);
  if (session) return resolveGlobalSessionDirectory(session);
  const indexed = getIndexedChildDirectory(sessionId);
  if (indexed) return indexed;
  cancelIndexRetry?.();
  cancelIndexRetry = onceChildLinksLoad(() => { void reseedGlobalSessionStatusFromHost().catch(() => undefined); });
  return null;
};

export const seedGlobalSessionStatusFromHost = (read = readHostSnapshot, scope?: HostBlockingSnapshotScope): Promise<void> => {
  const runtimeKey = getRuntimeKey();
  if (inFlight?.runtimeKey === runtimeKey) {
    if (inFlight.scoped && !scope) {
      inFlight.readAgain ??= { all: true, machines: new Set() };
      inFlight.readAgain.all = true;
    }
    return inFlight.promise;
  }
  const requestedAt = Date.now();
  const contextSince = sessionContextRevision();
  const promise: Promise<void> = (async () => {
    const snapshot = await readHostBlockingRequestsSnapshot(async () => {
      const response = await read(scope?.all === false ? scope.machines : undefined);
      return getRuntimeKey() === runtimeKey ? response : null;
    }, resolvePendingDirectory, scope);
    if (!snapshot || getRuntimeKey() !== runtimeKey) return;
    const answeredAt = Date.now();
    const status = useGlobalSessionStatusStore.getState();
    const entities = useGlobalSessionsStore.getState().entityById;
    const events = buildHostStatusSeedEvents(snapshot, {
      isKnown: (sessionId) => status.statusById.has(sessionId) || status.observedById.has(sessionId),
      resolveDirectory: (sessionId) => {
        const session = entities.get(sessionId);
        return session ? resolveGlobalSessionDirectory(session) : null;
      },
    });
    for (const [directory, payloads] of events) {
      applyGlobalSessionStatusEvents(directory, payloads);
    }
    const { activeSessionIds } = useGlobalSessionStatusStore.getState();
    const held = new Set(Object.keys(snapshot.sessions).filter((sessionId) => isHeldHere(sessionId, activeSessionIds)));
    applyHostTurnStarts(buildHostTurnStarts(snapshot, (sessionId) => held.has(sessionId)), held, { requestedAt, answeredAt });
    if (snapshot.context) seedSessionContextFromHost(new Map(Object.entries(snapshot.context)), contextSince);
  })().finally(() => {
    if (inFlight?.promise !== promise) return;
    const again = inFlight.readAgain;
    inFlight = null;
    if (again && getRuntimeKey() === runtimeKey) void seedGlobalSessionStatusFromHost(undefined, again).catch(() => undefined);
  });
  inFlight = { runtimeKey, promise, scoped: scope?.all === false, readAgain: null };
  return promise;
};

export const seedHostStatusWhenSessionListLoads = (): (() => void) => useGlobalSessionsStore.subscribe((state, previous) => {
  if (!state.authoritativeSessions || previous.authoritativeSessions) return;
  void seedGlobalSessionStatusFromHost().catch(() => undefined);
});

const TURN_START_REQUEST_DELAY_MS = 300;
let turnStartRequest: ReturnType<typeof setTimeout> | null = null;

export const requestHostTurnStarts = (): void => {
  if (turnStartRequest !== null) return;
  turnStartRequest = setTimeout(() => {
    turnStartRequest = null;
    if (needsHostTurnStarts()) void seedGlobalSessionStatusFromHost();
  }, TURN_START_REQUEST_DELAY_MS);
};
