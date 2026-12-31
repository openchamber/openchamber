import { z } from 'zod';

import type { JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';
import { readCappedText } from '../upstreams/event-sources.js';
import { createUpstreamSessionIndex } from '../upstreams/session-index.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
import type { ClaimsStore, SessionClaims } from './claims-store.js';
import { failureCode } from './errors.js';
import { publicKind } from './host.js';
import type { NodeLiveStatus, NodeProjectEntry, NodeReach, NodeSidebarEntry } from './host.js';
import { adaptSessionRecord, isSpaceKey, isUnderNodesRoot, nodeKeyOf } from './paths.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import type { StreamAnswer, StreamRequest } from './transport.js';

export const NODE_DROP_CODES = Object.freeze({
  malformed: 'node_session_malformed',
  outsideRoot: 'node_session_outside_root',
  hostId: 'node_session_host_id',
  claimed: 'node_session_claimed',
  eventHostSession: 'node_event_host_session',
  eventOutsideRoot: 'node_event_outside_root',
});

const LIST_TTL_MS = 2_000;
const LIST_FAILURE_BACKOFF_MS = 10_000;
const SESSION_PAGE_LIMIT = 100;
const SESSION_MAX_PAGES = 10;
const SESSION_LIST_TIMEOUT_MS = 10_000;
const MAX_SESSION_LIST_BYTES = 8 * 1024 * 1024;
const KEY_PREFIX = 'node:';
const NOT_ON_HUB_MEMORY = 10_000;
const HUB_PROBE_MS = 1_500;
const HUB_LOOKUP_MS = 5_000;
const UNKNOWN_OWNER_MS = 30_000;
const FORCED_LIST_GAP_MS = 1_000;
const NOWHERE_MS = 5_000;
const FIND_WAIT_MS = 4_000;
const RECONCILE_LOOKUPS_PER_READ = 8;
const RECONCILE_RECHECK_MS = 60_000;

const nextCursorSchema = z.string().min(1);
const MACHINE_PATH = /^(?:\/|[A-Za-z]:\/)/;

export const upstreamKeyOfNode = (nodeId: string) => `${KEY_PREFIX}${nodeId}`;
export const nodeIdOfUpstreamKey = (key: string) => (key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : null);

export const isMachinePath = (directory: string) => {
  const value = directory.replace(/\\/g, '/');
  return MACHINE_PATH.test(value) && !isUnderNodesRoot(value) && !isSpaceKey(value);
};

export interface NodeSessionsHost {
  known(): Promise<NodeRecord[]>;
  liveOf(nodeId: string): { reach: NodeReach; route: NodeRoute['kind'] | null; status: NodeLiveStatus | null; projects: NodeProjectEntry[] | null; sidebar?: NodeSidebarEntry | null; chatsRoots?: string[] | null };
  request(nodeId: string, request: StreamRequest): Promise<StreamAnswer>;
  want(nodeId: string): void;
  isBlocked(): boolean;
}

export interface HubProject {
  directory: string;
  identity: string | null;
  identityUnread?: boolean;
  prefix?: string;
}

export const atSamePathInRepository = (left: string | undefined, right: string | undefined) => left === undefined || right === undefined || left === right;

const isIdentityUnread = (project: { identity: string | null; identityUnread?: boolean | undefined }) => project.identityUnread ?? project.identity === null;

const isRecord = (value: unknown): value is { [key: string]: unknown } => z.object({}).passthrough().safeParse(value).success;
const sortTimeSchema = z.object({ time: z.object({ updated: z.number() }) });

const fieldOf = (value: JsonValue | undefined, key: string) => (value !== undefined && isJsonObject(value) ? value[key] : undefined);

export function createNodeSessions({ host, hubName, readHubProjects, hubHolds, claimsStore = null, project = (_nodeId, record) => record, hubProbeMs = HUB_PROBE_MS, hubLookupMs = HUB_LOOKUP_MS, findWaitMs = FIND_WAIT_MS, listTimeoutMs = SESSION_LIST_TIMEOUT_MS, onListChange = () => undefined, logger = console, now = Date.now }: {
  host: NodeSessionsHost;
  claimsStore?: ClaimsStore | null;
  project?: (nodeId: string, record: JsonValue) => JsonValue;
  hubName?: () => string;
  readHubProjects: () => Promise<HubProject[]>;
  hubHolds: (sessionId: string, signal: AbortSignal) => Promise<boolean | null>;
  hubProbeMs?: number;
  hubLookupMs?: number;
  findWaitMs?: number;
  listTimeoutMs?: number;
  onListChange?: (nodeId: string) => void;
  logger?: { warn?: (message: string) => void };
  now?: () => number;
}) {
  const index = createUpstreamSessionIndex({
    logTag: '[nodes]',
    describe: (key) => `machine ${nodeIdOfUpstreamKey(key) ?? key}`,
    ownsDirectory: isMachinePath,
    codes: NODE_DROP_CODES,
    keepClaimsUntilForgotten: true,
    onClaimsChange: (change) => persistClaims(change),
    onDeleted: (key, sessionId) => { void releaseDurably(key, sessionId); },
    logger,
  });
  const readAt = new Map<string, number>();
  const retryAt = new Map<string, number>();
  const refreshing = new Map<string, { controller: AbortController; scan: { maxPages: number; changedIds: Set<string> }; done: Promise<boolean> }>();
  let durable: Promise<void> = Promise.resolve();

  const storedClaims = (without: string | null = null): SessionClaims => index.claimEntries().flatMap(([sessionId, key]) => {
    const nodeId = nodeIdOfUpstreamKey(key);
    return nodeId === null || sessionId === without ? [] : [[sessionId, nodeId]];
  });

  const writeThrough = (claims: SessionClaims) => {
    const store = claimsStore;
    if (store === null) return durable;
    durable = durable.then(() => store.saveNow(claims));
    return durable;
  };

  const persistClaims = (change: 'added' | 'released') => {
    if (change === 'released') void writeThrough(storedClaims());
    else claimsStore?.save(storedClaims());
  };

  const releaseDurably = async (key: string, sessionId: string) => {
    if (index.claimedBy(sessionId) !== key) return;
    await writeThrough(storedClaims(sessionId));
    index.release(key, sessionId);
  };

  const restoreClaims = async () => {
    if (claimsStore === null) return;
    const saved = await claimsStore.load();
    const known = new Set((await host.known()).map((node) => node.id));
    const kept = saved.filter(([, nodeId]) => known.has(nodeId));
    index.restoreClaims(kept.map(([sessionId, nodeId]) => [sessionId, upstreamKeyOfNode(nodeId)]));
    if (kept.length !== saved.length) persistClaims('released');
  };
  const restored = restoreClaims().catch((error: Error) => { logger.warn?.(`[nodes] the saved session claims could not be restored: ${error.message}`); });

  const forgetRemovedMachines = (nodes: NodeRecord[]) => {
    const known = new Set(nodes.map((node) => upstreamKeyOfNode(node.id)));
    for (const key of new Set([...index.claimKeys(), ...Array.from(refreshing.keys(), upstreamKeyOfNode)])) {
      const nodeId = nodeIdOfUpstreamKey(key);
      if (nodeId !== null && !known.has(key)) forget(nodeId);
    }
  };

  const readNodeSessions = async (nodeId: string, signal: AbortSignal, scan: { maxPages: number }) => {
    const records: JsonValue[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < scan.maxPages; page += 1) {
      const query = new URLSearchParams({ origin: 'own', limit: String(SESSION_PAGE_LIMIT) });
      if (cursor !== null) query.set('cursor', cursor);
      signal.throwIfAborted();
      const answer = await host.request(nodeId, { path: `/api/session?${query}`, headers: { accept: 'application/json' }, signal });
      if (answer.status !== 200) {
        answer.body.resume();
        throw new Error(`status ${answer.status}`);
      }
      const payload: JsonValue = JSON.parse(await readCappedText(answer.body, MAX_SESSION_LIST_BYTES));
      const data = Array.isArray(payload) ? payload : fieldOf(payload, 'data');
      if (!Array.isArray(data)) throw new Error('the list is not a list');
      records.push(...data);
      const next = nextCursorSchema.safeParse(fieldOf(fieldOf(payload, 'cursor'), 'next'));
      if (!next.success || data.length < SESSION_PAGE_LIMIT) return { records, complete: true };
      cursor = next.data;
    }
    return { records, complete: false };
  };

  const refresh = (node: NodeRecord, force = false): Promise<boolean> => {
    const key = upstreamKeyOfNode(node.id);
    host.want(node.id);
    const running = refreshing.get(node.id);
    if (host.liveOf(node.id).reach !== 'online') {
      running?.controller.abort();
      refreshing.delete(node.id);
      index.markUnreachable(key);
      readAt.delete(node.id);
      return Promise.resolve(false);
    }
    if (running) {
      if (force) running.scan.maxPages = SESSION_MAX_PAGES;
      return running.done;
    }
    if (!force && (retryAt.get(node.id) ?? -Infinity) > now()) return Promise.resolve(false);
    if (!force && now() - (readAt.get(node.id) ?? -Infinity) < LIST_TTL_MS) return Promise.resolve(true);
    const controller = new AbortController();
    const scan = { maxPages: force ? SESSION_MAX_PAGES : 1, changedIds: new Set<string>() };
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(listTimeoutMs)]);
    const done = Promise.resolve().then(async () => {
      const previous = index.snapshot().find((entry) => entry.key === key);
      try {
        const { records, complete } = await readNodeSessions(node.id, signal, scan);
        signal.throwIfAborted();
        const unchanged = scan.changedIds.size === 0;
        const valid = unchanged ? records : records.filter((record) => {
          const id = fieldOf(record, 'id');
          return !scan.changedIds.has(String(id));
        });
        const accepted = index.acceptList(key, valid, { complete: complete && unchanged, adapt: (record) => project(node.id, adaptSessionRecord(node.id, record)) });
        if (unchanged) readAt.set(node.id, now());
        retryAt.delete(node.id);
        if (previous?.state !== accepted.state || previous.conflicts !== accepted.conflicts
          || JSON.stringify(previous.records) !== JSON.stringify(accepted.records)) onListChange(node.id);
        void reconcile(node.id, records);
        return complete && unchanged;
      } catch (error) {
        if (controller.signal.aborted) return false;
        logger.warn?.(`[nodes] the session list of machine ${node.id} did not come: ${failureCode(error) ?? (error instanceof Error ? error.message : 'error')}`);
        const stale = index.markUnreachable(key);
        readAt.delete(node.id);
        retryAt.set(node.id, now() + LIST_FAILURE_BACKOFF_MS);
        if (previous && previous.state !== stale.state) onListChange(node.id);
        return false;
      }
    }).finally(() => {
      if (refreshing.get(node.id)?.controller === controller) refreshing.delete(node.id);
    });
    refreshing.set(node.id, { controller, scan, done });
    return done;
  };

  const checkedAt = new Map<string, number>();
  const checking = new Set<string>();
  const stillHolds = async (nodeId: string, sessionId: string) => {
    const answer = await host.request(nodeId, { path: `/api/session/${encodeURIComponent(sessionId)}`, headers: { accept: 'application/json' }, timeoutMs: SESSION_LIST_TIMEOUT_MS });
    answer.body.resume();
    return answer.status !== 404;
  };
  const reconcile = async (nodeId: string, records: JsonValue[]) => {
    const key = upstreamKeyOfNode(nodeId);
    const listed = new Set(records.map((record) => fieldOf(record, 'id')));
    const missing = index.claimedIdsOf(key)
      .filter((sessionId) => !listed.has(sessionId) && !checking.has(sessionId) && now() - (checkedAt.get(sessionId) ?? -Infinity) >= RECONCILE_RECHECK_MS)
      .slice(0, RECONCILE_LOOKUPS_PER_READ);
    await Promise.all(missing.map(async (sessionId) => {
      checking.add(sessionId);
      try {
        if (await stillHolds(nodeId, sessionId)) {
          checkedAt.set(sessionId, now());
          if (checkedAt.size > NOT_ON_HUB_MEMORY) checkedAt.delete(checkedAt.keys().next().value ?? '');
        } else {
          checkedAt.delete(sessionId);
          await releaseDurably(key, sessionId);
        }
      } catch {
        return;
      } finally {
        checking.delete(sessionId);
      }
    }));
  };

  const readHubProjectsByIdentity = async () => {
    const byIdentity = new Map<string, string[]>();
    const prefixes = new Map<string, string>();
    const unread: string[] = [];
    try {
      for (const project of await readHubProjects()) {
        if (project.identityUnread) unread.push(project.directory);
        if (!project.identity) continue;
        byIdentity.set(project.identity, [...(byIdentity.get(project.identity) ?? []), project.directory]);
        if (project.prefix !== undefined) prefixes.set(project.directory, project.prefix);
      }
    } catch {
      return null;
    }
    return { byIdentity, prefixes, unread };
  };

  const markOf = async (nodes: NodeRecord[]) => {
    const read = await readHubProjectsByIdentity();
    const byIdentity = read?.byIdentity ?? new Map<string, string[]>();
    const hubDirectoriesOf = (project: NodeProjectEntry) => {
      const sameRepository = project.identity ? byIdentity.get(project.identity) ?? [] : [];
      const samePath = sameRepository.filter((directory) => atSamePathInRepository(read?.prefixes.get(directory), project.prefix));
      return samePath.length > 0 ? samePath : sameRepository;
    };
    const lists = new Map(index.snapshot().map((entry) => [entry.key, entry]));
    return nodes.map((node) => {
      const live = host.liveOf(node.id);
      const list = lists.get(upstreamKeyOfNode(node.id));
      const kept = new Set(live.status?.satellite?.map((project) => project.directory));
      const icon = live.status?.icon ?? node.last?.icon;
      return {
        id: node.id,
        name: node.name,
        serverId: node.serverId,
        showInSidebar: node.showInSidebar !== false,
        ...(icon && { icon }),
        state: list?.state ?? 'unknown',
        conflicts: list?.conflicts ?? 0,
        reach: live.reach,
        route: live.route === null ? null : publicKind(live.route),
        slots: live.status?.slots ?? null,
        ...(live.projects === null && { projectsKnown: false }),
        ...(read && (live.projects === null || live.projects.some(isIdentityUnread)) && { hubProjects: Object.fromEntries(byIdentity), hubProjectPrefixes: Object.fromEntries(read.prefixes) }),
        ...((!read || read.unread.length > 0) && { hubProjectsUnread: read?.unread ?? true }),
        ...(live.sidebar && { sidebar: live.sidebar }),
        ...(live.chatsRoots && { chatsRoots: live.chatsRoots.flatMap((root) => { try { return [nodeKeyOf(node.id, root)]; } catch { return []; } }) }),
        ...(hubName && { hubName: hubName() }),
        projects: (live.projects ?? []).flatMap((project) => {
          try {
            const hubDirectories = hubDirectoriesOf(project);
            return [{
              directory: nodeKeyOf(node.id, project.directory),
              ...(project.projectId && { projectId: project.projectId }),
              path: project.directory,
              name: project.name,
              icon: project.icon,
              color: project.color,
              identity: project.identity,
              ...(isIdentityUnread(project) && { identityUnread: true }),
              ...(project.prefix !== undefined && { prefix: project.prefix }),
              hubProjectDirectory: hubDirectories[0] ?? null,
              hubProjectDirectories: hubDirectories,
              ...(kept.has(project.directory) && { startsInWorktree: true }),
              worktreeDetails: project.worktrees.flatMap(({ directory, ...details }) => {
                try {
                  return [{ directory: nodeKeyOf(node.id, directory), ...details }];
                } catch {
                  return [];
                }
              }),
              worktrees: project.worktrees.flatMap((worktree) => {
                try {
                  return [nodeKeyOf(node.id, worktree.directory)];
                } catch {
                  return [];
                }
              }),
            }];
          } catch {
            return [];
          }
        }),
        records: list?.records ?? [],
      };
    });
  };

  const mergeSessionList = async <Payload>(payload: Payload, limit = Infinity, machineId?: string) => {
    const hostRecords = Array.isArray(payload) ? payload : isRecord(payload) ? payload.data : undefined;
    if (Array.isArray(hostRecords)) index.observeHostRecords(hostRecords);
    if (host.isBlocked()) return payload;
    await restored;
    await durable;
    const registered = await host.known();
    forgetRemovedMachines(registered);
    const nodes = machineId ? registered.filter((node) => node.id === machineId) : registered;
    for (const node of nodes) void refresh(node);
    const mark = nodes.length === 0 ? [] : await markOf(nodes);
    const local = !machineId && Array.isArray(hostRecords) ? hostRecords : [];
    const room = Math.max(0, limit - local.length);
    const records = mark.flatMap((entry) => entry.records.slice(0, SESSION_PAGE_LIMIT))
      .map((record) => ({ record, updated: sortTimeSchema.safeParse(record).data?.time.updated ?? 0 }))
      .sort((a, b) => b.updated - a.updated).slice(0, room).map(({ record }) => record);
    const included = new Set(records);
    const marks = mark.map(({ records, ...entry }) => ({
      ...entry,
      ...(!machineId && records.slice(0, SESSION_PAGE_LIMIT).some((record) => !included.has(record)) && { clipped: true }),
      state: entry.state === 'complete' && records.some((record) => !included.has(record)) ? 'partial' : entry.state,
    }));
    if (Array.isArray(payload)) return [...local, ...records];
    if (isRecord(payload) && Array.isArray(payload.data)) {
      const merged: MergedSessionList = { ...payload, ...(machineId && { cursor: {} }), data: [...local, ...records], nodes: marks };
      return merged;
    }
    return payload;
  };

  const holderOf = (sessionId: string) => {
    if (index.isHostSessionId(sessionId)) return null;
    const key = index.claimedBy(sessionId);
    return key === null ? null : nodeIdOfUpstreamKey(key);
  };

  const notOnHub = new Map<string, true>();
  const lookups = new Map<string, Promise<void>>();
  const unknownUntil = new Map<string, number>();
  let generation = 0;
  const learnOwner = (sessionId: string) => {
    const running = lookups.get(sessionId);
    if (running) return running;
    const startedIn = generation;
    const abort = new AbortController();
    const deadline = setTimeout(() => abort.abort(), hubLookupMs);
    deadline.unref?.();
    const lookup = Promise.resolve().then(() => hubHolds(sessionId, abort.signal)).catch(() => null).then((onHub) => {
      clearTimeout(deadline);
      if (onHub === true) index.observeHostId(sessionId);
      if (onHub === null && startedIn === generation) {
        unknownUntil.set(sessionId, now() + UNKNOWN_OWNER_MS);
        if (unknownUntil.size > NOT_ON_HUB_MEMORY) unknownUntil.delete(unknownUntil.keys().next().value ?? '');
      }
      if (onHub !== false) return;
      notOnHub.set(sessionId, true);
      if (notOnHub.size > NOT_ON_HUB_MEMORY) notOnHub.delete(notOnHub.keys().next().value ?? '');
    }).finally(() => { lookups.delete(sessionId); });
    lookups.set(sessionId, lookup);
    return lookup;
  };

  const confirmHolder = async (sessionId: string) => {
    await restored;
    await durable;
    const holder = holderOf(sessionId);
    if (holder === null || notOnHub.has(sessionId) || (unknownUntil.get(sessionId) ?? -Infinity) > now()) return holder;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, hubProbeMs);
      timer.unref?.();
      void learnOwner(sessionId).then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return holderOf(sessionId);
  };

  type Scan = { listeners: Set<() => void>; done: Promise<boolean> };
  let scan: Scan | null = null;
  let scannedAt = -Infinity;
  const scanLists = (): Scan | null => {
    if (scan) return scan;
    if (now() - scannedAt < FORCED_LIST_GAP_MS) return null;
    scannedAt = now();
    const listeners = new Set<() => void>();
    const done = host.known().then(async (nodes) => {
      const read = await Promise.all(nodes.map((node) => refresh(node, true).then((complete) => {
        for (const listener of listeners) listener();
        return complete;
      })));
      return read.every(Boolean);
    }).catch(() => false).finally(() => { scan = null; });
    scan = { listeners, done };
    return scan;
  };

  const nowhereUntil = new Map<string, number>();
  const rememberNowhere = (sessionId: string) => {
    nowhereUntil.set(sessionId, now() + NOWHERE_MS);
    if (nowhereUntil.size > NOT_ON_HUB_MEMORY) nowhereUntil.delete(nowhereUntil.keys().next().value ?? '');
  };

  const findHolder = async (sessionId: string) => {
    const known = holderOf(sessionId);
    if (known !== null || index.isHostSessionId(sessionId) || host.isBlocked()) return known;
    if ((nowhereUntil.get(sessionId) ?? -Infinity) > now() || (await host.known()).length === 0) return null;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, hubProbeMs);
      timer.unref?.();
      void learnOwner(sessionId).then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    if (index.isHostSessionId(sessionId) || !notOnHub.has(sessionId)) return null;
    const current = scanLists();
    if (!current) return holderOf(sessionId);
    return new Promise<string | null>((resolve) => {
      let settled = false;
      const finish = (holder: string | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        current.listeners.delete(check);
        resolve(holder);
      };
      const check = () => {
        const holder = holderOf(sessionId);
        if (holder !== null) finish(holder);
      };
      const deadline = setTimeout(() => finish(holderOf(sessionId)), findWaitMs);
      deadline.unref?.();
      current.listeners.add(check);
      void current.done.then((complete) => {
        const holder = holderOf(sessionId);
        if (holder === null && complete) rememberNowhere(sessionId);
        finish(holder);
      });
    });
  };

  const forget = (nodeId: string) => {
    refreshing.get(nodeId)?.controller.abort();
    refreshing.delete(nodeId);
    index.forget(upstreamKeyOfNode(nodeId));
    readAt.delete(nodeId);
    retryAt.delete(nodeId);
  };

  const forgetInconclusiveOwners = () => {
    generation += 1;
    unknownUntil.clear();
  };

  const hostPageLimit = (limit: number) => {
    if (host.isBlocked()) return limit;
    const count = index.snapshot().reduce((sum, entry) => sum + Math.min(SESSION_PAGE_LIMIT, entry.records.length), 0);
    return limit - Math.min(count, Math.floor(limit / 2));
  };

  const settleLists = () => Promise.all([...refreshing.values()].map(({ done }) => done));
  const invalidate = (nodeId: string, sessionID?: string) => {
    readAt.delete(nodeId);
    if (sessionID) {
      index.invalidateRecord(upstreamKeyOfNode(nodeId), sessionID);
      refreshing.get(nodeId)?.scan.changedIds.add(sessionID);
    }
  };
  return { index, hostPageLimit, mergeSessionList, holderOf, confirmHolder, findHolder, forgetInconclusiveOwners, forget, restored, settleLists, flushClaims: async () => { await settleLists(); await durable; await claimsStore?.flush(); }, invalidate };
}

export type NodeSessions = ReturnType<typeof createNodeSessions>;
