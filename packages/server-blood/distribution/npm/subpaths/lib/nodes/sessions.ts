import { z } from 'zod';
import { binding } from '../../native.js';
import { publicKind } from '../../node-failure.js';
import { atSamePathInRepository, nodeIdOfUpstreamKey, upstreamKeyOfNode } from '../../node-session-keys.js';
import { isJsonObject } from '../event-stream/guards.js';
import { isRecord } from '../shared/object-guards.js';
import { readCappedText } from '../upstreams/event-sources.js';
import { createUpstreamSessionIndex } from '../upstreams/session-index.js';
import { failureCode, failureMessage } from './errors.js';
import { adaptSessionRecord, isSpaceKey, isUnderNodesRoot, nodeKeyOf } from './paths.js';
import type { JsonValue } from '../../../contracts/lib/event-stream/contracts.js';
import type { MergedSessionList } from '../../../contracts/lib/upstreams/session-index.js';
import type { SessionClaims } from '../../../contracts/lib/nodes/claims-store.js';
import type { NodeProjectEntry } from '../../../contracts/lib/nodes/project-report.js';
import type { NodeRecord } from './registry.js';
import type * as API from '../../../contracts/lib/nodes/sessions.js';
export type * from '../../../contracts/lib/nodes/sessions.js';
export { atSamePathInRepository, nodeIdOfUpstreamKey, upstreamKeyOfNode };

export const NODE_DROP_CODES: typeof API.NODE_DROP_CODES = Object.freeze({
  malformed: 'node_session_malformed', outsideRoot: 'node_session_outside_root', hostId: 'node_session_host_id', claimed: 'node_session_claimed',
  eventHostSession: 'node_event_host_session', eventOutsideRoot: 'node_event_outside_root',
});
interface MachineProject { directory: string }
const isUnread = binding<(project: NodeProjectEntry) => boolean>('spaces.machineUnread');
const describeProjects = binding<(projects: NodeProjectEntry[], key: (directory: string) => string | null, folders: (project: NodeProjectEntry) => string[],
  kept: Set<string | null>) => MachineProject[]>('spaces.machineProjects');
const page = 100;
const pages = 10;
const memory = 10000;
const cursors = z.string().min(1);
const updatedAt = z.object({ time: z.object({ updated: z.number() }) });
type Scan = { listeners: Set<() => void>; done: Promise<boolean> };
type Reading = { abort: AbortController; pages: number; changed: Set<string>; done: Promise<boolean> };
class Remembered<V> extends Map<string, V> {
  override set(key: string, value: V) {
    super.set(key, value);
    const [oldest] = this.keys();
    if (this.size > memory && oldest !== undefined) this.delete(oldest);
    return this;
  }
}
export const isMachinePath = (directory: string) => {
  const path = directory.replaceAll('\\', '/');
  return /^(?:\/|[A-Za-z]:\/)/.test(path) && !isUnderNodesRoot(path) && !isSpaceKey(path);
};
const field = (value: JsonValue | undefined, key: string) => value !== undefined && isJsonObject(value) ? value[key] : undefined;
function within(work: Promise<void>, ms: number) {
  return new Promise<void>(done => {
    const timer = setTimeout(done, ms);
    timer.unref?.();
    void work.then(() => { clearTimeout(timer); done(); });
  });
}
function keyOf(node: string, directory: string) {
  try { return nodeKeyOf(node, directory); } catch { return null; }
}

export const createNodeSessions: typeof API.createNodeSessions = ({
  host, hubName, readHubProjects, hubHolds, claimsStore = null, project = (_, record) => record, hubProbeMs = 1500, hubLookupMs = 5000, findWaitMs = 4000,
  listTimeoutMs = 10000, onListChange = () => undefined, logger = console, now = Date.now,
}) => {
  const readings = new Map<string, Reading>();
  const readAt = new Map<string, number>();
  const retryAt = new Map<string, number>();
  const checkedAt = new Remembered<number>();
  const checking = new Set<string>();
  const elsewhere = new Remembered<true>();
  const unknownUntil = new Remembered<number>();
  const nowhereUntil = new Remembered<number>();
  const lookups = new Map<string, Promise<void>>();
  const later = (times: Map<string, number>, key: string) => (times.get(key) ?? -Infinity) > now();
  let durable = Promise.resolve();
  let generation = 0;
  let scan: Scan | null = null;
  let scannedAt = -Infinity;

  const claims = (without?: string): SessionClaims => index.claimEntries().flatMap(([session, key]) => {
    const node = nodeIdOfUpstreamKey(key);
    return node === null || session === without ? [] : [[session, node]];
  });
  function saveNow(without?: string) {
    if (!claimsStore) return durable;
    const rows = claims(without);
    durable = durable.then(() => claimsStore.saveNow(rows));
    return durable;
  }
  const index = createUpstreamSessionIndex({
    logTag: '[nodes]', describe: key => `machine ${nodeIdOfUpstreamKey(key) ?? key}`, ownsDirectory: isMachinePath, codes: NODE_DROP_CODES,
    keepClaimsUntilForgotten: true, logger, onDeleted: (key, session) => { void release(key, session); },
    onClaimsChange(change) {
      if (change === 'released') void saveNow();
      else claimsStore?.save(claims());
    },
  });
  async function release(key: string, session: string) {
    if (index.claimedBy(session) !== key) return;
    await saveNow(session);
    index.release(key, session);
  }
  async function restore() {
    if (!claimsStore) return;
    const saved = await claimsStore.load();
    const nodes = new Set((await host.known()).map(node => node.id));
    const kept = saved.filter(([, node]) => nodes.has(node));
    index.restoreClaims(kept.map(([session, node]) => [session, upstreamKeyOfNode(node)]));
    if (kept.length < saved.length) void saveNow();
  }
  const restored = restore().catch(error => { logger.warn?.(`[nodes] the saved session claims could not be restored: ${failureMessage(error)}`); });

  function forget(node: string) {
    readings.get(node)?.abort.abort();
    for (const map of [readings, readAt, retryAt]) map.delete(node);
    index.forget(upstreamKeyOfNode(node));
  }
  async function readList(node: string, signal: AbortSignal, reading: Reading) {
    const records: JsonValue[] = [];
    let cursor: string | undefined;
    for (let count = 0; count < reading.pages; count++) {
      const query = new URLSearchParams({ origin: 'own', limit: String(page), ...(cursor && { cursor }) });
      signal.throwIfAborted();
      const answer = await host.request(node, { path: `/api/session?${query}`, headers: { accept: 'application/json' }, signal });
      if (answer.status !== 200) {
        answer.body.resume();
        throw new Error(`status ${answer.status}`);
      }
      const payload: JsonValue = JSON.parse(await readCappedText(answer.body, 8 * 1024 * 1024));
      const rows = Array.isArray(payload) ? payload : field(payload, 'data');
      if (!Array.isArray(rows)) throw new Error('the list is not a list');
      records.push(...rows);
      cursor = cursors.safeParse(field(field(payload, 'cursor'), 'next')).data;
      if (!cursor || rows.length < page) return { records, complete: true };
    }
    return { records, complete: false };
  }
  async function verify(node: string, records: JsonValue[]) {
    const key = upstreamKeyOfNode(node);
    const listed = new Set(records.map(record => field(record, 'id')));
    const missing = index.claimedIdsOf(key)
      .filter(id => !listed.has(id) && !checking.has(id) && now() - (checkedAt.get(id) ?? -Infinity) >= 60000).slice(0, 8);
    await Promise.all(missing.map(async id => {
      checking.add(id);
      try {
        const path = `/api/session/${encodeURIComponent(id)}`;
        const { status, body } = await host.request(node, { path, headers: { accept: 'application/json' }, timeoutMs: 10000 });
        body.resume();
        if (status !== 404) return void checkedAt.set(id, now());
        checkedAt.delete(id);
        await release(key, id);
      } catch { return; } finally { checking.delete(id); }
    }));
  }
  async function read(node: string, reading: Reading) {
    const key = upstreamKeyOfNode(node);
    const { signal } = reading.abort;
    await Promise.resolve();
    const before = index.snapshot().find(entry => entry.key === key);
    try {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(listTimeoutMs)]);
      const { records, complete } = await readList(node, deadline, reading);
      deadline.throwIfAborted();
      const steady = !reading.changed.size;
      const after = index.acceptList(key, records.filter(record => !reading.changed.has(String(field(record, 'id')))), {
        complete: complete && steady, adapt: record => project(node, adaptSessionRecord(node, record)),
      });
      if (steady) readAt.set(node, now());
      retryAt.delete(node);
      const same = before?.state === after.state && before.conflicts === after.conflicts && JSON.stringify(before.records) === JSON.stringify(after.records);
      if (!same) onListChange(node);
      void verify(node, records);
      return complete && steady;
    } catch (error) {
      if (signal.aborted) return false;
      const reason = failureCode(error) ?? (error instanceof Error ? error.message : 'error');
      logger.warn?.(`[nodes] the session list of machine ${node} did not come: ${reason}`);
      const after = index.markUnreachable(key);
      readAt.delete(node);
      retryAt.set(node, now() + 10000);
      if (before && before.state !== after.state) onListChange(node);
      return false;
    } finally { if (readings.get(node) === reading) readings.delete(node); }
  }
  async function refresh(node: string, force = false): Promise<boolean> {
    host.want(node);
    const running = readings.get(node);
    if (host.liveOf(node).reach !== 'online') {
      running?.abort.abort();
      for (const map of [readings, readAt]) map.delete(node);
      index.markUnreachable(upstreamKeyOfNode(node));
      return false;
    }
    if (running) {
      if (force) running.pages = pages;
      return running.done;
    }
    if (!force && later(retryAt, node)) return false;
    if (!force && now() - (readAt.get(node) ?? -Infinity) < 2000) return true;
    const { promise: done, resolve } = Promise.withResolvers<boolean>();
    const reading: Reading = { abort: new AbortController(), pages: force ? pages : 1, changed: new Set(), done };
    readings.set(node, reading);
    void read(node, reading).then(resolve);
    return done;
  }

  async function hubProjects() {
    const folders = new Map<string, string[]>();
    const prefixes = new Map<string, string>();
    const unread: string[] = [];
    try {
      for (const { directory, identity, identityUnread, prefix } of await readHubProjects()) {
        if (identityUnread) unread.push(directory);
        if (!identity) continue;
        folders.set(identity, [...folders.get(identity) ?? [], directory]);
        if (prefix !== undefined) prefixes.set(directory, prefix);
      }
    } catch { return null; }
    return { folders, prefixes, unread };
  }
  async function marks(nodes: NodeRecord[]) {
    const hub = await hubProjects();
    const lists = new Map(index.snapshot().map(entry => [entry.key, entry]));
    const matching = ({ identity, prefix }: NodeProjectEntry) => {
      const all = identity ? hub?.folders.get(identity) ?? [] : [];
      const exact = all.filter(directory => atSamePathInRepository(hub?.prefixes.get(directory), prefix));
      return exact.length ? exact : all;
    };
    return nodes.map(({ id, name, serverId, last }) => {
      const { reach, route, status, projects, sidebar, chatsRoots } = host.liveOf(id);
      const list = lists.get(upstreamKeyOfNode(id));
      const icon = status?.icon ?? last?.icon;
      const unclear = !projects || projects.some(isUnread);
      return {
        id, name, serverId, ...(icon && { icon }), state: list?.state ?? 'unknown', conflicts: list?.conflicts ?? 0, reach, route: route === null ? null : publicKind(route), slots: status?.slots ?? null,
        ...(!projects && { projectsKnown: false }),
        ...(hub && unclear && { hubProjects: Object.fromEntries(hub.folders), hubProjectPrefixes: Object.fromEntries(hub.prefixes) }),
        ...((!hub || hub.unread.length) && { hubProjectsUnread: hub?.unread ?? true }), ...(sidebar && { sidebar }),
        ...(chatsRoots && { chatsRoots: chatsRoots.flatMap(root => keyOf(id, root) ?? []) }), ...(hubName && { hubName: hubName() }),
        projects: describeProjects(projects ?? [], directory => keyOf(id, directory), matching, new Set(status?.satellite?.map(item => item.directory))),
        records: list?.records ?? [],
      };
    });
  }

  const holderOf = (session: string) => {
    const key = index.isHostSessionId(session) ? null : index.claimedBy(session);
    return key === null ? null : nodeIdOfUpstreamKey(key);
  };
  function learn(session: string) {
    const running = lookups.get(session);
    if (running) return running;
    const started = generation;
    const signal = AbortSignal.timeout(hubLookupMs);
    async function ask() {
      const held = await Promise.resolve().then(() => hubHolds(session, signal)).catch(() => null);
      if (held) index.observeHostId(session);
      if (held === null && started === generation) unknownUntil.set(session, now() + 30000);
      if (held === false) elsewhere.set(session, true);
      lookups.delete(session);
    }
    const lookup = ask();
    lookups.set(session, lookup);
    return lookup;
  }
  function readAll() {
    if (scan) return scan;
    if (now() - scannedAt < 1000) return null;
    scannedAt = now();
    const listeners = new Set<() => void>();
    async function all() {
      const nodes = await host.known();
      const complete = await Promise.all(nodes.map(async ({ id }) => {
        const result = await refresh(id, true);
        for (const listener of listeners) listener();
        return result;
      }));
      return complete.every(Boolean);
    }
    scan = { listeners, done: all().catch(() => false).finally(() => { scan = null; }) };
    return scan;
  }
  const settleLists = () => Promise.all(Array.from(readings.values(), reading => reading.done));
  return {
    index, holderOf, forget, restored, settleLists,
    async mergeSessionList(payload, limit = Infinity, machineId) {
      const own = Array.isArray(payload) ? payload : isRecord(payload) && Array.isArray(payload.data) ? payload.data : null;
      if (own) index.observeHostRecords(own);
      if (host.isBlocked()) return payload;
      await restored;
      await durable;
      const registered = await host.known();
      const known = new Set(registered.map(node => node.id));
      for (const id of new Set([...Array.from(index.claimKeys(), nodeIdOfUpstreamKey), ...readings.keys()])) if (id !== null && !known.has(id)) forget(id);
      const nodes = machineId ? registered.filter(node => node.id === machineId) : registered;
      for (const { id } of nodes) void refresh(id);
      const entries = nodes.length ? await marks(nodes) : [];
      const local = machineId || !own ? [] : own;
      const records = entries.flatMap(entry => entry.records.slice(0, page))
        .map(record => ({ record, at: updatedAt.safeParse(record).data?.time.updated ?? 0 }))
        .sort((a, b) => b.at - a.at).slice(0, Math.max(0, limit - local.length)).map(item => item.record);
      if (Array.isArray(payload)) return [...local, ...records];
      if (!own || !isRecord(payload)) return payload;
      const shown = new Set(records);
      const merged: MergedSessionList = {
        ...payload, ...(machineId && { cursor: {} }), data: [...local, ...records],
        nodes: entries.map(({ records: rows, ...entry }) => {
          const hidden = rows.findIndex(record => !shown.has(record));
          return { ...entry, ...(!machineId && hidden >= 0 && hidden < page && { clipped: true }), state: entry.state === 'complete' && hidden >= 0 ? 'partial' : entry.state };
        }),
      };
      return merged;
    },
    async confirmHolder(session) {
      await restored;
      await durable;
      const holder = holderOf(session);
      if (holder === null || elsewhere.has(session) || later(unknownUntil, session)) return holder;
      await within(learn(session), hubProbeMs);
      return holderOf(session);
    },
    async findHolder(session) {
      const holder = holderOf(session);
      if (holder !== null || index.isHostSessionId(session) || host.isBlocked()) return holder;
      if (later(nowhereUntil, session) || !(await host.known()).length) return null;
      await within(learn(session), hubProbeMs);
      if (index.isHostSessionId(session) || !elsewhere.has(session)) return null;
      const current = readAll();
      if (!current) return holderOf(session);
      const { promise, resolve } = Promise.withResolvers<void>();
      const check = () => { if (holderOf(session) !== null) resolve(); };
      current.listeners.add(check);
      void current.done.then(complete => {
        if (complete && holderOf(session) === null) nowhereUntil.set(session, now() + 5000);
        resolve();
      });
      await within(promise, findWaitMs);
      current.listeners.delete(check);
      return holderOf(session);
    },
    forgetInconclusiveOwners() { generation++; unknownUntil.clear(); },
    hostPageLimit(limit) {
      if (host.isBlocked()) return limit;
      const count = index.snapshot().reduce((sum, entry) => sum + Math.min(page, entry.records.length), 0);
      return limit - Math.min(count, Math.floor(limit / 2));
    },
    async flushClaims() {
      await settleLists();
      await durable;
      await claimsStore?.flush();
    },
    invalidate(node, session) {
      readAt.delete(node);
      if (!session) return;
      index.invalidateRecord(upstreamKeyOfNode(node), session);
      readings.get(node)?.changed.add(session);
    },
  };
};
