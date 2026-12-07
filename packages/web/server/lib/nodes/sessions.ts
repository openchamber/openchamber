import { z } from 'zod';

import type { JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';
import { readCappedText } from '../upstreams/event-sources.js';
import { createUpstreamSessionIndex } from '../upstreams/session-index.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
import type { ClaimsStore, SessionClaims } from './claims-store.js';
import { failureCode } from './errors.js';
import { publicKind } from './host.js';
import type { NodeLiveStatus, NodeProjectEntry, NodeReach } from './host.js';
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
  liveOf(nodeId: string): { reach: NodeReach; route: NodeRoute['kind'] | null; status: NodeLiveStatus | null; projects: NodeProjectEntry[] | null };
  request(nodeId: string, request: StreamRequest): Promise<StreamAnswer>;
  want(nodeId: string): void;
  isBlocked(): boolean;
}

export interface HubProject {
  directory: string;
  identity: string | null;
}

export type NodeMarkReach = 'online' | 'unreachable' | 'needs_update' | 'refused';

const markReach = (reach: NodeReach): NodeMarkReach => (reach === 'checking' ? 'unreachable' : reach);

const isRecord = (value: unknown): value is { [key: string]: unknown } => z.object({}).passthrough().safeParse(value).success;

const fieldOf = (value: JsonValue | undefined, key: string) => (value !== undefined && isJsonObject(value) ? value[key] : undefined);

export function createNodeSessions({ host, readHubProjects, hubHolds, claimsStore = null, project = (_nodeId, record) => record, hubProbeMs = HUB_PROBE_MS, hubLookupMs = HUB_LOOKUP_MS, findWaitMs = FIND_WAIT_MS, logger = console, now = Date.now }: {
  host: NodeSessionsHost;
  claimsStore?: ClaimsStore | null;
  project?: (nodeId: string, record: JsonValue) => JsonValue;
  readHubProjects: () => Promise<HubProject[]>;
  hubHolds: (sessionId: string, signal: AbortSignal) => Promise<boolean | null>;
  hubProbeMs?: number;
  hubLookupMs?: number;
  findWaitMs?: number;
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
    for (const key of index.claimKeys()) {
      const nodeId = nodeIdOfUpstreamKey(key);
      if (nodeId !== null && !known.has(key)) forget(nodeId);
    }
  };

  const readNodeSessions = async (nodeId: string) => {
    const records: JsonValue[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < SESSION_MAX_PAGES; page += 1) {
      const query = new URLSearchParams({ origin: 'own', limit: String(SESSION_PAGE_LIMIT) });
      if (cursor !== null) query.set('cursor', cursor);
      const answer = await host.request(nodeId, { path: `/api/session?${query}`, headers: { accept: 'application/json' }, timeoutMs: SESSION_LIST_TIMEOUT_MS });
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

  const refresh = async (node: NodeRecord) => {
    const key = upstreamKeyOfNode(node.id);
    host.want(node.id);
    if (host.liveOf(node.id).reach !== 'online') {
      index.markUnreachable(key);
      readAt.delete(node.id);
      return;
    }
    if (now() - (readAt.get(node.id) ?? -Infinity) < LIST_TTL_MS) return;
    try {
      const { records, complete } = await readNodeSessions(node.id);
      index.acceptList(key, records, { complete, adapt: (record) => project(node.id, adaptSessionRecord(node.id, record)) });
      readAt.set(node.id, now());
      void reconcile(node.id, records);
    } catch (error) {
      logger.warn?.(`[nodes] the session list of machine ${node.id} did not come: ${failureCode(error) ?? (error instanceof Error ? error.message : 'error')}`);
      index.markUnreachable(key);
      readAt.delete(node.id);
    }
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

  const hubProjectsByIdentity = async () => {
    const byIdentity = new Map<string, string[]>();
    try {
      for (const project of await readHubProjects()) {
        if (!project.identity) continue;
        byIdentity.set(project.identity, [...(byIdentity.get(project.identity) ?? []), project.directory]);
      }
    } catch {
      return byIdentity;
    }
    return byIdentity;
  };

  const markOf = async (nodes: NodeRecord[]) => {
    const byIdentity = await hubProjectsByIdentity();
    const lists = new Map(index.snapshot().map((entry) => [entry.key, entry]));
    return nodes.map((node) => {
      const live = host.liveOf(node.id);
      const list = lists.get(upstreamKeyOfNode(node.id));
      const kept = new Set(live.status?.satellite?.map((project) => project.directory));
      return {
        id: node.id,
        name: node.name,
        serverId: node.serverId,
        state: list?.state ?? 'unknown',
        conflicts: list?.conflicts ?? 0,
        reach: markReach(live.reach),
        route: live.route === null ? null : publicKind(live.route),
        slots: live.status?.slots ?? null,
        projects: (live.projects ?? []).flatMap((project) => {
          try {
            return [{
              directory: nodeKeyOf(node.id, project.directory),
              path: project.directory,
              name: project.name,
              identity: project.identity,
              hubProjectDirectory: project.identity ? byIdentity.get(project.identity)?.[0] ?? null : null,
              hubProjectDirectories: project.identity ? byIdentity.get(project.identity) ?? [] : [],
              ...(kept.has(project.directory) && { startsInWorktree: true }),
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

  const mergeSessionList = async <Payload>(payload: Payload) => {
    const hostRecords = Array.isArray(payload) ? payload : isRecord(payload) ? payload.data : undefined;
    if (Array.isArray(hostRecords)) index.observeHostRecords(hostRecords);
    if (host.isBlocked()) return payload;
    await restored;
    await durable;
    const nodes = await host.known();
    forgetRemovedMachines(nodes);
    await Promise.all(nodes.map(refresh));
    const mark = nodes.length === 0 ? [] : await markOf(nodes);
    const records = mark.flatMap((entry) => entry.records);
    const marks = mark.map(({ records: _records, ...entry }) => entry);
    if (Array.isArray(payload)) return [...payload, ...records];
    if (isRecord(payload) && Array.isArray(payload.data)) {
      const merged: MergedSessionList = { ...payload, data: [...payload.data, ...records], nodes: marks };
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
      for (const node of nodes) readAt.delete(node.id);
      const read = await Promise.all(nodes.map((node) => refresh(node).then(() => {
        for (const listener of listeners) listener();
        return readAt.has(node.id);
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
    index.forget(upstreamKeyOfNode(nodeId));
    readAt.delete(nodeId);
  };

  const forgetInconclusiveOwners = () => {
    generation += 1;
    unknownUntil.clear();
  };

  return { index, mergeSessionList, holderOf, confirmHolder, findHolder, forgetInconclusiveOwners, forget, restored, flushClaims: async () => { await durable; await claimsStore?.flush(); }, invalidate: (nodeId: string) => { readAt.delete(nodeId); } };
}

export type NodeSessions = ReturnType<typeof createNodeSessions>;
