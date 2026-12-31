import { z } from 'zod';
import { binding } from '../../native.js';
import { sessionParentId } from '../session-lineage.js';
import { hasProperties } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/message-search/indexer.js';
import type { IndexedMessage, MessageSearchStoreLike } from './store.js';
export type { IndexerClient, IndexerOptions, IndexerSession } from '../../../contracts/lib/message-search/indexer.js';

type Session = API.IndexerSession;
type Indexer = ReturnType<typeof API.createMessageSearchIndexer>;
type Stored = Awaited<ReturnType<MessageSearchStoreLike['readSession']>>;
type SessionId = Awaited<ReturnType<MessageSearchStoreLike['sessionIds']>>[number];
type Archived = Awaited<ReturnType<NonNullable<API.IndexerOptions['getArchivedSessions']>>>;
type Mutation = { revision: number; archivedAt: SessionId | null; lifecycleKnown: boolean };
type Lifecycle = { revision: number; mutations: Map<SessionId, Mutation>; readers: Map<number, number>; deleted: Map<SessionId, number> };
type Job = { sessionId: string; directory: string; fromBackfill: boolean };
type Role = IndexedMessage['role'];

const sessionSchema = z.object({
  id: z.string().min(1),
  parentID: z.string().nullish(),
  metadata: z.unknown().optional(),
  title: z.string().nullish(),
  location: z.object({ directory: z.string() }).partial().nullish(),
  time: z.object({ created: z.number(), updated: z.number(), archived: z.number().nullish() }).partial().nullish(),
  revert: z.object({ messageID: z.string().nullish() }).nullish(),
});
const pageSchema = z.object({ data: z.array(z.unknown()), cursor: z.object({ next: z.string().nullish() }).nullish() });
const createdSchema = z.object({ time: z.object({ created: z.number() }) });
const eventSchema = z.object({
  type: z.string(),
  properties: z.object({
    sessionID: z.string().min(1),
    info: z.object({ title: z.string(), directory: z.string(), time: z.object({ completed: z.number() }).partial() }).partial().nullish(),
  }),
});
const archivedSchema = z.object({
  type: z.literal('session.archived'),
  created: z.number().nullable().catch(null),
  data: z.object({ sessionID: z.string().min(1) }),
});
type Page = z.output<typeof pageSchema>;

const markDeleted = binding<(state: Lifecycle, id: SessionId) => void>('messageSearch.deleted');
const wasDeleted = binding<(state: Lifecycle, id: SessionId, since: number) => boolean>('messageSearch.wasDeleted');
const readStart = binding<(state: Lifecycle) => number>('messageSearch.readStart');
const readEnd = binding<(state: Lifecycle, revision: number) => void>('messageSearch.readEnd');
const withArchiveTime = binding<(session: Session, at: number | null) => Session>('messageSearch.archiveTime');
const mergeSnapshot = binding<(state: Lifecycle, session: Session, since: number) => Session>('messageSearch.snapshot');
const eventStart = binding<(state: Lifecycle) => number>('messageSearch.eventStart');
const eventKnown = binding<(state: Lifecycle, id: string, revision: number, row: Stored) => void>('messageSearch.eventKnown');
const eventEnd = binding<(state: Lifecycle, id: string, revision: number, session: Session) => number | null | undefined>('messageSearch.eventEnd');
const readRows = binding<(records: Page['data'], id: string, role: Role, cutoff: number) =>
  { rows: IndexedMessage[]; complete: boolean; last: string | null }>('messageSearch.rows');
const isFresh = binding<(row: Stored, updatedAt: number | null) => boolean>('messageSearch.fresh');
const nextJob = binding<(live: Map<string, string>, backfill: Map<string, string>) => Job | null>('messageSearch.nextJob');

const SESSION_PAGE = 200;
const roles: readonly Role[] = ['user', 'assistant'];

export const createMessageSearchIndexer: typeof API.createMessageSearchIndexer = ({
  store, createClient, pageSize = 100, liveDebounceMs = 1500, backfillPauseMs = 25,
  getArchivedSessions = async () => null, listRootSessions, applyOwnedArchiveState = session => session, logger = console,
}) => {
  const state: Lifecycle = { revision: 0, mutations: new Map(), readers: new Map(), deleted: new Map() };
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const live = new Map<string, string>();
  const waiting = new Map<string, string>();
  const pending = new Set<Promise<void>>();
  let draining: Promise<void> | null = null;
  let backfill = { state: 'idle', total: 0, done: 0 };
  let run = 0;
  let stopped = false;

  const warn = (message: string) => (error: Error) => {
    logger.warn?.(`[message-search] ${message}:`, (hasProperties(error) ? error.message : undefined) ?? error);
  };
  const warnWhileRunning = (message: string) => (error: Error) => { if (!stopped) warn(message)(error); };
  function track(work: Promise<void>) {
    pending.add(work);
    void work.finally(() => pending.delete(work));
    return work;
  }
  async function reading(work: (since: number) => Promise<void>) {
    const since = readStart(state);
    try { await work(since); } finally { readEnd(state, since); }
  }
  const readOverlay = async () => ({ archived: await getArchivedSessions() });
  const effective = (session: Session, archived: Archived, since: number) =>
    mergeSnapshot(state, sessionSchema.parse(applyOwnedArchiveState(session, archived)), since);
  const save = (session: Session, directory: string) => store.upsertSession({
    id: session.id, directory, title: session.title ?? '', createdAt: session.time?.created,
    archivedAt: session.time?.archived, lifecycleKnown: true,
  });

  async function applyArchive(id: string, at: number | null) {
    const revision = eventStart(state);
    eventKnown(state, id, revision, await store.readSession(id));
    const overlay = await readOverlay().catch(warn('could not read archive overlay'));
    if (!overlay) return;
    const current = eventEnd(state, id, revision, applyOwnedArchiveState(withArchiveTime({ id }, at), overlay.archived));
    if (current !== undefined) await store.setArchiveState(id, current);
  }
  const archiveEvent = (id: string, at: number | null) => track(applyArchive(id, at).catch(warn('could not apply lifecycle event')));

  async function anchorExists(client: API.IndexerClient, id: string, anchor: SessionId | undefined) {
    if (!anchor) return false;
    try {
      await client.session.message.get({ sessionID: id, messageID: anchor });
      return true;
    } catch (error) {
      if (hasProperties(error) && error._tag === 'MessageNotFoundError') return false;
      throw error;
    }
  }

  async function indexRole(client: API.IndexerClient, id: string, role: Role, row: Stored, revertId: string | null, cutoff: number, retried: boolean) {
    let cursor = revertId ? null : row?.[`${role}_cursor`] ?? null;
    let anchor = row?.[`${role}_anchor`];
    for (;;) {
      let page: Page;
      try {
        page = pageSchema.parse(await client.message.list({
          sessionID: id, limit: pageSize, type: role, ...cursor ? { cursor } : { order: 'asc' },
        }));
      } catch (error) {
        if (cursor && !retried && hasProperties(error) && (error._tag === 'InvalidCursorError' || error._tag === 'InvalidRequestError')) return false;
        throw error;
      }
      if (!page.data.length && cursor && !retried && !await anchorExists(client, id, anchor)) return false;
      const { rows, complete, last } = readRows(page.data, id, role, cutoff);
      await store.putMessages(rows);
      if (!complete) return true;
      const next = page.cursor?.next;
      if (next && !revertId && last) {
        anchor = last;
        await store.setCursor(id, role, next, last);
      }
      if (!next || page.data.length < pageSize) return true;
      cursor = next;
    }
  }

  async function sync(id: string, hint: string, retried: boolean, since: number): Promise<void> {
    const client = createClient(hint);
    let session: Session;
    try {
      const archived = await getArchivedSessions();
      session = effective(sessionSchema.parse(await client.session.get({ sessionID: id })), archived, since);
    } catch (error) {
      if (!hasProperties(error) || error._tag !== 'SessionNotFoundError') throw error;
      await store.deleteSession(id);
      return;
    }
    if (wasDeleted(state, id, since)) return;
    if (sessionParentId(session)) {
      await store.deleteSession(id);
      return;
    }
    const directory = session.location?.directory || hint || '';
    await save({ ...session, id }, directory);
    const revertId = session.revert?.messageID ?? null;
    const known = await store.readSession(id);
    if ((known?.revert_id ?? null) !== revertId) await store.resetSession(id, revertId);
    let cutoff = Infinity;
    if (revertId) {
      const reverted = createdSchema.safeParse(await client.session.message.get({ sessionID: id, messageID: revertId }).catch(() => null));
      cutoff = reverted.success ? reverted.data.time.created : -Infinity;
    }
    const row = await store.readSession(id);
    for (const role of roles) {
      if (await indexRole(client, id, role, row, revertId, cutoff, retried)) continue;
      await store.resetSession(id, revertId);
      return syncSession(id, directory, { retried: true });
    }
    await store.markSynced(id, session.time?.updated ?? null);
  }
  const syncSession: Indexer['syncSession'] = (id, hint, { retried = false } = {}) => reading(since => sync(id, hint, retried, since));

  async function work() {
    for (let job = nextJob(live, waiting); job && !stopped; job = nextJob(live, waiting)) {
      await syncSession(job.sessionId, job.directory).catch(warnWhileRunning('could not index a session'));
      if (!job.fromBackfill) continue;
      backfill = { ...backfill, done: backfill.done + 1 };
      if (backfillPauseMs > 0) await new Promise(resolve => setTimeout(resolve, backfillPauseMs));
    }
    if (backfill.state === 'running' && !waiting.size) backfill = { ...backfill, state: 'done' };
  }
  function drain() {
    if (draining || stopped) return;
    draining = work().finally(() => {
      draining = null;
      if (live.size || waiting.size) drain();
    });
  }
  function queueLive(id: string, directory: string) {
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => {
      timers.delete(id);
      live.set(id, directory);
      drain();
    }, liveDebounceMs));
  }

  async function listRoots(client: API.IndexerClient) {
    const roots = new Map<SessionId, Session>();
    const add = (session: Session) => { if (!sessionParentId(session)) roots.set(session.id, session); };
    const indexed = listRootSessions ? await listRootSessions() : null;
    if (indexed) {
      for (const session of indexed) add(session);
      return roots;
    }
    let cursor: string | null | undefined;
    do {
      const page: Page = pageSchema.parse(await client.session.list({
        parentID: null, limit: SESSION_PAGE, ...cursor ? { cursor } : { order: 'desc' },
      }));
      for (const row of page.data) {
        const session = sessionSchema.safeParse(row);
        if (session.success) add(session.data);
      }
      cursor = page.data.length < SESSION_PAGE ? null : page.cursor?.next;
    } while (cursor);
    return roots;
  }

  async function removeMissing(roots: Map<SessionId, Session>, stale: () => boolean) {
    let removed = false;
    for (const id of await store.sessionIds()) {
      if (stale()) return;
      if (roots.has(id)) continue;
      if (id === undefined) throw new TypeError('Missing id column in search index');
      await store.deleteSession(id);
      markDeleted(state, id);
      removed = true;
    }
    const optimize = async () => { await store.optimizeFts?.(); };
    if (removed) await optimize().catch(warn('FTS optimize failed'));
  }

  async function fill(since: number) {
    const mine = ++run;
    const stale = () => mine !== run || stopped;
    const client = createClient('');
    const roots = await listRoots(client).catch(warnWhileRunning('could not list sessions'));
    if (!roots || stale()) return;
    const overlay = await readOverlay().catch(warn('could not read archive overlay'));
    if (!overlay || stale()) return;
    await removeMissing(roots, stale);
    let queued = 0;
    for (const root of roots.values()) {
      if (stale()) return;
      if (wasDeleted(state, root.id, since)) continue;
      const session = effective(root, overlay.archived, since);
      const directory = session.location?.directory ?? '';
      await save(session, directory);
      if (stale()) return;
      const known = await store.readSession(session.id);
      if (stale()) return;
      if (isFresh(known, session.time?.updated ?? null)) continue;
      waiting.set(session.id, directory);
      queued++;
    }
    if (stale()) return;
    await store.markLifecycleComplete();
    backfill = { state: queued ? 'running' : 'done', total: queued, done: 0 };
    drain();
  }

  const background = (message: string, change: () => void | Promise<void>) => {
    void track(Promise.resolve(change()).catch(warn(message)));
  };
  return {
    processPayload(payload, directory = '') {
      if (stopped) return;
      const event = eventSchema.safeParse(payload);
      if (!event.success) return;
      const { type, properties: { sessionID: id, info } } = event.data;
      if (type === 'session.idle' || (type === 'message.updated' && info?.time?.completed !== undefined)) queueLive(id, directory);
      else if (type === 'session.updated') {
        const { title, directory: folder } = info ?? {};
        if (title !== undefined) background('could not rename session', () => store.renameSession(id, title));
        if (folder) background('could not move session', () => store.moveSession(id, folder));
      } else if (type === 'session.unarchived') return archiveEvent(id, null);
      else if (type === 'session.deleted') {
        clearTimeout(timers.get(id));
        for (const queue of [timers, live, waiting]) queue.delete(id);
        markDeleted(state, id);
        background('could not delete session', () => store.deleteSession(id));
      }
      return;
    },
    onConnected() {
      if (!stopped) void track(reading(fill).catch(warnWhileRunning('backfill failed')));
    },
    processArchiveEvent(payload) {
      if (stopped) return;
      const event = archivedSchema.safeParse(payload);
      return event.success ? archiveEvent(event.data.data.sessionID, event.data.created) : undefined;
    },
    status: async () => ({ backfill: { ...backfill, queued: waiting.size }, ...await store.counts() }),
    async idle() {
      await draining;
      while (pending.size) await Promise.all(pending);
    },
    syncSession,
    stop() {
      stopped = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
};
