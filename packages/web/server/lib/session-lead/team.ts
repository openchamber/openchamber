import { z } from 'zod';
import type { JsonValue } from '../event-stream/contracts.js';
import { isString } from '../shared/guards.js';
import type { IndexedSession } from '../session-index/index.js';
import type { PendingRequests } from '../opencode/session-runtime.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import type { createStrategy } from './strategy.js';
import type { createRoster } from './roster.js';
import type { WaitingPageChange } from '../opencode/session-runtime.js';
import type { createPoolRuntime } from '../pools/runtime.js';
import { sessionTokenCount } from '../session-index/index.js';
import { trackBackground } from './background.js';
import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { createLeadOverview } from './overview.js';
import { replySchema, type LeadJournal } from './journal.js';

const inbox = z.object({
  type: z.literal('session.inbox.enqueued'),
  data: z.object({ sessionID: z.string(), inboxID: z.string(), item: z.object({
    type: z.string(), payload: z.object({ metadata: z.looseObject({}).optional() }).optional(),
  }) }),
});
export interface TeamSources {
  executing?: ReturnType<typeof createPoolRuntime>['executing'] | undefined;
  pendingRequests: () => Readonly<Record<string, PendingRequests>>;
  indexed: (id: string) => IndexedSession | null;
  isQuiet: (id: string) => boolean;
  ready: () => Promise<boolean>;
}
interface Options extends TeamSources {
  changedOverview?: (owner: string) => void;
  probe?: SessionActivityProbe;
  roster?: ReturnType<typeof createRoster>;
  journal: LeadJournal;
  strategy: ReturnType<typeof createStrategy>;
  overview: ReturnType<typeof createLeadOverview>;
  live: () => Promise<string[]>;
  leads: (signal: AbortSignal) => Promise<{ id: string }[]>;
}

export function createLeadTeam({ journal, strategy, overview, indexed, ready, isQuiet, live, leads, pendingRequests, roster, executing, probe, changedOverview }: Options) {
  const participants = new Map<string, string>();
  const continuing = new Map<string, string>();
  const members = new Map<string, Set<string>>();
  const busy = new Map<string, { id: string; parent?: string | undefined }>();
  const held = new Map<string, Set<string>>();
  const internal = new Set<string>();
  const poolMembers = new Map<string, Set<string>>();
  const poolClocks = new Map<string, Set<string>>();
  let recovery: AbortController | undefined;
  const changed = new Set<string>();
  const ownerOf = (id: string) => {
    const visited = new Set<string>();
    while (id.includes(':')) {
      if (visited.has(id)) return null;
      visited.add(id);
      const parent = roster?.parent(id);
      if (!parent) return null;
      id = parent;
    }
    let session = indexed(id);
    if (session?.archived) return null;
    while (session && !visited.has(session.id)) {
      visited.add(session.id);
      if (session.leadDirectory !== null) return session.id;
      if (!session.parentID) break;
      session = indexed(session.parentID);
    }
    return null;
  };
  const update = (key: string, owner: string | null) => {
    const previous = participants.get(key);
    if (owner === previous) return;
    if (previous) {
      continuing.delete(key);
      participants.delete(key);
      const team = members.get(previous);
      team?.delete(key);
      if (!team?.size) {
        members.delete(previous);
        strategy.checkpoint(previous);
      }
      roster?.transition(previous, key, false);
    }
    if (!owner) return;
    participants.set(key, owner);
    const team = members.get(owner) ?? new Set<string>();
    members.set(owner, team);
    team.add(key);
    if (team.size === 1) strategy.start(owner);
    roster?.transition(owner, key, true);
  };
  const background = probe && trackBackground({ probe, ownerOf, update, changedOverview });
  const reconcile = (key: string) => {
    const session = busy.get(key);
    const owner = session && !held.has(key) && !internal.has(key) && !isQuiet(key) ? ownerOf(session.parent ?? session.id) : null;
    update(key, owner);
  };
  const poolChanged = (parent: string) => {
    const owner = ownerOf(parent);
    if (!owner) return null;
    const { pools, changed } = overview.syncPools(parent);
    const running = new Set<string>();
    const remote = new Set<string>();
    for (const pool of pools) {
      if (!pool.running) continue;
      const attempts = executing?.(pool.poolId);
      if (!attempts || attempts.some(({ sessionId }) => !sessionId)) running.add(`pool:${pool.poolId}`);
      for (const { machine, sessionId } of attempts ?? []) {
        if (!sessionId || !machine) continue;
        const key = `${machine.nodeId}:${sessionId}`;
        remote.add(key);
        roster?.record(owner, { nodeId: machine.nodeId, name: machine.name, parentSessionId: parent, sessionId, pool: pool.poolId, settled: false });
      }
    }
    for (const key of poolMembers.get(parent) ?? []) if (!remote.has(key)) {
      forget(key);
      roster?.finish(owner, key);
    }
    if (remote.size) poolMembers.set(parent, remote);
    else poolMembers.delete(parent);
    for (const key of poolClocks.get(parent) ?? []) if (!running.has(key)) update(key, null);
    if (running.size) poolClocks.set(parent, running);
    else poolClocks.delete(parent);
    for (const key of running) update(key, owner);
    return changed ? owner : null;
  };
  const pause = (id: string) => {
    overview.cancel(id);
    strategy.pause(id);
    roster?.pause(id);
    for (const key of members.get(id) ?? []) {
      participants.delete(key);
      continuing.delete(key);
    }
    members.delete(id);
  };
  const forget = (key: string) => {
    busy.delete(key);
    held.delete(key);
    internal.delete(key);
    update(key, null);
  };
  const observe = (event: TranslatedEvent, node?: { id: string; parent: string | null }) => {
    const props = event.properties;
    if (!('sessionID' in props) || !isString(props.sessionID)) return;
    const id = props.sessionID;
    const key = node ? `${node.id}:${id}` : id;
    const parent = node?.parent ?? roster?.parent(key);
    switch (event.type) {
      case 'session.created': {
        if (!node || !('info' in props)) return;
        const info = z.object({ parentID: z.string().optional(), title: z.string().optional(), time: z.object({ created: z.number() }).optional() }).safeParse(props.info).data;
        const ancestor = parent ?? (info?.parentID ? `${node.id}:${info.parentID}` : null);
        const owner = ancestor && ownerOf(ancestor);
        if (owner && ancestor) roster?.record(owner, { nodeId: node.id, sessionId: id, parentSessionId: ancestor, title: info?.title, born: info?.time?.created, settled: false });
        return;
      }
      case 'session.updated': {
        if (!node || !parent || !('info' in props)) return;
        const usage = z.object({ tokens: sessionTokenCount, cost: z.number().nonnegative() }).safeParse(props.info).data;
        const owner = ownerOf(parent);
        if (owner && usage) roster?.record(owner, { nodeId: node.id, sessionId: id, parentSessionId: parent, settled: false, ...usage });
        return;
      }
      case 'session.status':
        if (recovery) changed.add(key);
        if (node && !parent) return;
        roster?.observe(key);
        if (node && parent) {
          const owner = ownerOf(parent);
          if (owner) roster?.record(owner, { nodeId: node.id, sessionId: id, parentSessionId: parent, settled: false });
        }
        if (!('status' in props) || props.status?.type !== 'busy') return forget(key);
        busy.set(key, { id, parent });
        break;
      case 'session.deleted':
      case 'session.archived':
        if (recovery) changed.add(key);
        forget(key);
        if (!node) {
          pause(id);
          if (event.type === 'session.deleted') journal.remove(id);
        }
        return;
      case 'permission.asked':
      case 'form.created': {
        const requests = held.get(key) ?? new Set<string>();
        const request = 'form' in props ? props.form?.id : 'id' in props ? props.id : null;
        if (isString(request)) requests.add(request);
        held.set(key, requests);
        break;
      }
      case 'permission.replied':
      case 'form.settled': {
        const request = 'formID' in props ? props.formID : 'requestID' in props ? props.requestID : null;
        if (isString(request)) held.get(key)?.delete(request);
        if (!held.get(key)?.size) held.delete(key);
        break;
      }
      default: return;
    }
    reconcile(key);
  };
  const onInbox = (value: JsonValue, node?: string) => {
    const data = inbox.safeParse(value).data?.data;
    if (!data) return;
    if (data.item.type === 'user') {
      const key = node ? `${node}:${data.sessionID}` : data.sessionID;
      const owner = ownerOf(key);
      if (owner) {
        const sender = z.object({ openchamber: z.object({ promptedBy: z.object({ sessionID: z.string() }) }) })
          .safeParse(data.item.payload?.metadata).data?.openchamber.promptedBy.sessionID;
        const peer = sender && sender !== owner && sender !== key && participants.get(key) === owner
          && !node && ownerOf(sender) === owner;
        const db = journal.database();
        const continued = continuing.has(key);
        if (peer) {
          const job = db.get(`SELECT id FROM lead_assignments WHERE owner=? AND member=? AND superseded IS NULL
            ORDER BY sent DESC,rowid DESC LIMIT 1`, [owner, key]);
          if (job && isString(job.id) && job.id !== data.inboxID) continuing.set(key, job.id);
        } else continuing.delete(key);
        db.run(`UPDATE lead_assignments SET superseded=?
          WHERE member=? AND superseded IS NULL AND id<>?`, [Date.now(), key, data.inboxID]);
        if (!peer && (continued || db.get('SELECT changes() AS count')?.count)) changedOverview?.(owner);
      }
    }
    if (node) return;
    const metadata = data.item.payload?.metadata;
    if (data.item.type === 'synthetic' && metadata?.openchamberLeadAnswer) {
      const reply = replySchema.safeParse(metadata.openchamberLeadAnswer).data;
      if (reply && journal.matches(data.sessionID, data.inboxID, reply)) journal.confirm(data.sessionID, data.inboxID);
    }
    if (metadata?.source === 'openchamber-strategy') {
      if (!busy.has(data.sessionID)) internal.add(data.sessionID);
    } else if (internal.delete(data.sessionID)) reconcile(data.sessionID);
  };
  const indexChanged = (id?: string) => {
    background?.reconcile();
    if (id && !indexed(id)?.leadDirectory) pause(id);
    for (const key of busy.keys()) reconcile(key);
    if (id && indexed(id)?.leadDirectory) poolChanged(id);
  };
  const disconnect = () => {
    recovery?.abort();
    recovery = undefined;
    changed.clear();
    overview.stop();
    background?.stop();
    strategy.stop();
    roster?.disconnect();
    busy.clear();
    held.clear();
    internal.clear();
    poolMembers.clear();
    poolClocks.clear();
    participants.clear();
    continuing.clear();
    members.clear();
  };
  const recover = async () => {
    recovery?.abort();
    const controller = new AbortController();
    recovery = controller;
    changed.clear();
    try {
      if (!await ready() || controller.signal.aborted) return;
      roster?.restore();
      void background?.recover();
      const [ids, owners] = await Promise.all([live(), leads(controller.signal)]);
      if (controller.signal.aborted) return;
      const pending = pendingRequests();
      for (const id of ids) {
        if (!changed.has(id)) busy.set(id, { id });
        const requests = pending[id];
        if (!requests || !busy.has(id)) continue;
        const blocked = [...requests.permissions, ...requests.forms, ...requests.pages ?? []].map((request) => request.id).filter(isString);
        if (blocked.length) held.set(id, new Set(blocked));
      }
      roster?.ready();
      indexChanged();
      for (const { id } of owners) poolChanged(id);
    } finally {
      if (recovery === controller) {
        recovery = undefined;
        changed.clear();
      }
    }
  };
  const dropNode = (node: string) => {
    background?.drop(node);
    roster?.drop(node);
    for (const key of busy.keys()) if (key.startsWith(`${node}:`)) forget(key);
  };
  const remotePending = (node: string) => {
    const pending = pendingRequests();
    for (const [key, { id }] of busy) {
      if (!key.startsWith(`${node}:`)) continue;
      const requests = pending[id];
      const blocked = requests ? [...requests.permissions, ...requests.forms].map((request) => request.id).filter(isString) : [];
      if (blocked.length) held.set(key, new Set(blocked));
      else held.delete(key);
      reconcile(key);
    }
  };
  const page = ({ sessionId, callId, type }: WaitingPageChange) => {
    if (!isString(sessionId) || !isString(callId)) return;
    const requests = held.get(sessionId) ?? new Set<string>();
    if (type === 'waiting') requests.add(callId);
    if (type === 'settled') requests.delete(callId);
    if (requests.size) held.set(sessionId, requests);
    else held.delete(sessionId);
    reconcile(sessionId);
  };
  const activity = (owner: string) => ({
    ...background?.snapshot(owner),
    waitingForHuman: [...held.keys()].filter((key) => ownerOf(key) === owner).length,
    executing: [...members.get(owner) ?? []].filter((key) => !key.startsWith('job:') && !key.startsWith('pool:')).length,
  });
  return { observe, onInbox, poolChanged, indexChanged, disconnect, recover, dropNode, remotePending, page, ownerOf, forget, background, activity, continuing };
}
