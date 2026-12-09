import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  type JsonValue,
  createSessionStateStore,
  isSessionRecordPath,
  mergeMetadataPatch,
  overlaySessionResponseBody,
  type SessionArchiveOnOpenCode,
  type SessionMetadata,
  type SessionMetadataOnOpenCode,
  type SessionStateFs,
} from './openchamberSessionState';

/** OpenCode's side: `write` replaces the whole object, as PATCH does. */
const createFakeOpenCode = (records: Record<string, SessionMetadata> = {}) => {
  const sessions = new Map(Object.entries(records));
  const openCode: SessionMetadataOnOpenCode = {
    read: async (id) => sessions.get(id) ?? null,
    write: async (id, metadata) => {
      if (!sessions.has(id)) throw new Error('not found');
      sessions.set(id, metadata);
    },
  };
  return { openCode, sessions };
};

/** The store joins its file names with the platform separator. */
const dataFile = (name: string) => path.join('/data', name);

/** In-memory file system: the store must read before every write and rename atomically. */
const createMemoryFs = (initial: Record<string, string> = {}) => {
  const files = new Map(Object.entries(initial));
  const writes: string[] = [];
  const fsPromises: SessionStateFs = {
    readFile: async (filePath) => {
      const content = files.get(filePath);
      if (content === undefined) {
        const error = new Error('missing') as Error & { code?: string };
        error.code = 'ENOENT';
        throw error;
      }
      return content;
    },
    writeFile: async (filePath, data) => {
      files.set(filePath, data);
      writes.push(filePath);
    },
    rename: async (from, to) => {
      const content = files.get(from);
      if (content === undefined) throw new Error(`rename source missing: ${from}`);
      files.delete(from);
      files.set(to, content);
    },
    mkdir: async () => undefined,
  };
  return { fsPromises, files, writes };
};

describe('openchamber session state store', () => {
  it('rejects a stale metadata update without erasing a concurrent pin', async () => {
    const memory = createMemoryFs();
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises });
    const old = { openchamber: { context_obligatory_messages: [{ id: 'old' }] } };
    const newer = { openchamber: { context_obligatory_messages: [{ id: 'old' }, { id: 'new' }] } };
    const { openCode, sessions } = createFakeOpenCode({ ses_a: newer });

    const result = await store.compareAndSetMetadata('ses_a', old, { openchamber: { context_obligatory_messages: [{ id: 'copy' }] } }, openCode);

    assert.deepEqual(result, { metadata: newer, conflict: true });
    assert.deepEqual(sessions.get('ses_a'), newer);
  });

  it('serializes concurrent conditional metadata writes for one session', async () => {
    const memory = createMemoryFs();
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises });
    const { openCode, sessions } = createFakeOpenCode({ ses_a: { initial: true } });
    const [first, second] = await Promise.all([
      store.compareAndSetMetadata('ses_a', { initial: true }, { first: true }, openCode),
      store.compareAndSetMetadata('ses_a', { initial: true }, { second: true }, openCode),
    ]);
    assert.equal(first.conflict, false);
    assert.equal(second.conflict, true);
    assert.deepEqual(second.metadata, { initial: true, first: true });
    assert.deepEqual(sessions.get('ses_a'), { initial: true, first: true });
  });

  it('creates the unread baseline once and reads it back, sharing the web server file', async () => {
    const memory = createMemoryFs();
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 1000 });
    assert.equal(await store.readUnreadBaseline(), 1000);
    assert.equal(memory.files.get(dataFile('sessions-unread.json')), JSON.stringify({ since: 1000 }));
    const later = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 9000 });
    assert.equal(await later.readUnreadBaseline(), 1000);
  });

  it('leaves an unreadable unread baseline alone', async () => {
    const memory = createMemoryFs({ [dataFile('sessions-unread.json')]: '{ broken' });
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 9000 });
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      assert.equal(await store.readUnreadBaseline(), null);
    } finally {
      console.warn = warn;
    }
    assert.equal(memory.files.get(dataFile('sessions-unread.json')), '{ broken');
  });

  /** OpenCode's archive route; ids in `refused` answer an error. */
  const fakeArchive = ({ refused = [] as string[], archived = {} as Record<string, number | null> } = {}) => {
    const calls: Array<[string, boolean]> = [];
    const removed: Array<[string, string | undefined]> = [];
    const stopped: string[] = [];
    const state = { ...archived };
    const openCode: SessionArchiveOnOpenCode = {
      setArchived: async (sessionID, archive) => {
        calls.push([sessionID, archive]);
        if (refused.includes(sessionID)) throw Object.assign(new Error('missing'), { name: 'SessionNotFoundError' });
        await Promise.resolve();
        state[sessionID] = archive ? 1000 : null;
      },
      readArchivedAt: async (sessionID) => (sessionID in state ? state[sessionID] : undefined),
      remove: async (sessionID, directory) => {
        if (!(sessionID in state)) return 'missing';
        removed.push([sessionID, directory]);
        delete state[sessionID];
        return 'removed';
      },
      stopShells: (sessionID) => { stopped.push(sessionID); },
    };
    return { openCode, calls, removed, state, stopped };
  };

  it('deletes a session only while it is still archived before the cutoff, after a restore queued ahead of it', async () => {
    // ses_legacy is archived only in the file an older version left.
    const memory = createMemoryFs({ [dataFile('sessions-archive.json')]: JSON.stringify({ ses_legacy: 100 }) });
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 1000 });
    // More sessions than the restore sends at once; the one a delete races is last.
    const others = ['ses_r1', 'ses_r2', 'ses_r3', 'ses_r4', 'ses_r5', 'ses_r6'];
    const { openCode, removed, state } = fakeArchive({
      archived: { ...Object.fromEntries(others.map((id) => [id, 100])), ses_old: 100, ses_restored: 100, ses_recent: 900, ses_active: null, ses_legacy: null },
    });

    const restore = store.unarchive([...others, 'ses_restored'], openCode);
    const outcomes = await Promise.all(['ses_old', 'ses_restored', 'ses_recent', 'ses_active', 'ses_legacy', 'ses_gone']
      .map((id) => store.deleteIfArchivedBefore(id, 500, '/repo', openCode)));
    await restore;

    assert.deepEqual(outcomes, ['deleted', 'kept', 'kept', 'kept', 'deleted', 'missing']);
    assert.deepEqual(removed.sort(), [['ses_legacy', '/repo'], ['ses_old', '/repo']]);
    assert.deepEqual(Object.keys(state).sort(), ['ses_active', 'ses_r1', 'ses_r2', 'ses_r3', 'ses_r4', 'ses_r5', 'ses_r6', 'ses_recent', 'ses_restored']);
    assert.deepEqual(await store.readArchived(), {});
  });

  it('keeps a session whose archive file cannot be read', async () => {
    const memory = createMemoryFs();
    memory.fsPromises.readFile = async () => { throw new Error('EACCES'); };
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 1000 });
    const { openCode, removed } = fakeArchive({ archived: { ses_old: 100 } });
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      await assert.rejects(store.deleteIfArchivedBefore('ses_old', 500, undefined, openCode), /could not be read/);
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(removed, []);
  });

  it('archives and restores on OpenCode, reports what it refused, stops the commands of what it archived, and writes no file', async () => {
    const memory = createMemoryFs();
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 1000 });
    const { openCode, calls, stopped } = fakeArchive({ refused: ['ses_missing'] });

    assert.deepEqual(await store.archive(['ses_a', 'ses_missing', 'ses_a'], null, openCode), {
      archived: [{ id: 'ses_a', archivedAt: 1000 }],
      failedIds: ['ses_missing'],
    });
    assert.deepEqual(await store.unarchive(['ses_a'], openCode), { restored: [{ id: 'ses_a', archivedAt: null }], failedIds: [] });
    assert.deepEqual(calls, [['ses_a', true], ['ses_missing', true], ['ses_a', false]]);
    assert.deepEqual(stopped, ['ses_a']);
    assert.deepEqual(memory.writes, []);
  });

  it('drops the entry of a session OpenCode now holds, and writes nothing when there is none', async () => {
    const memory = createMemoryFs({ [dataFile('sessions-archive.json')]: JSON.stringify({ ses_a: 500, ses_c: 2000 }) });
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 1000 });
    const { openCode } = fakeArchive();

    await store.unarchive(['ses_a'], openCode);
    assert.deepEqual(await store.readArchived(), { ses_c: 2000 });
    const writes = memory.writes.length;
    await store.archive(['ses_b'], null, openCode);
    assert.equal(memory.writes.length, writes);
  });

  it('keeps OpenCode changes when the archive file cannot be read', async () => {
    const memory = createMemoryFs();
    memory.fsPromises.readFile = async () => { throw new Error('EACCES'); };
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 1000 });
    const { openCode } = fakeArchive({ refused: ['ses_down'] });
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      assert.deepEqual(await store.archive(['ses_a', 'ses_down'], null, openCode), {
        archived: [{ id: 'ses_a', archivedAt: 1000 }],
        failedIds: ['ses_down'],
      });
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(memory.writes, []);
  });

  it('moves an unreadable file aside instead of overwriting it', async () => {
    const memory = createMemoryFs({ [dataFile('sessions-archive.json')]: '{not json' });
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises, now: () => 5 });

    assert.deepEqual(await store.readArchived(), {});
    assert.equal(memory.files.get(dataFile('sessions-archive.json.corrupt-5')), '{not json');
  });

  it('merges metadata patches on OpenCode per key and deletes on null', async () => {
    const memory = createMemoryFs();
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises });
    const { openCode, sessions } = createFakeOpenCode({ ses_a: { kind: 'review' } });

    await store.setMetadata('ses_a', { openchamber: { goal: { objective: 'ship' }, assist: { recap: 'r' } } }, openCode);
    const merged = await store.setMetadata('ses_a', { openchamber: { goal: null, pinned: true } }, openCode);

    assert.deepEqual(merged, { kind: 'review', openchamber: { assist: { recap: 'r' }, pinned: true } });
    assert.deepEqual(sessions.get('ses_a'), merged);
    assert.deepEqual(await store.getMetadata('ses_a', openCode), merged);
    assert.deepEqual(await store.getMetadata('ses_missing', openCode), {});
    await assert.rejects(store.setMetadata('ses_missing', { a: 1 }, openCode));
    // Nothing touches the legacy file.
    assert.equal(memory.files.has(dataFile('sessions-metadata.json')), false);
  });

  it('folds a legacy entry into the first write, then drops it from the file', async () => {
    const memory = createMemoryFs({
      [dataFile('sessions-metadata.json')]: JSON.stringify({ ses_a: { openchamber: { goal: { id: 'g1' } } }, ses_b: { x: 1 } }),
    });
    const store = createSessionStateStore({ dataDir: '/data', fsPromises: memory.fsPromises });
    const { openCode, sessions } = createFakeOpenCode({ ses_a: { kind: 'review' } });

    assert.deepEqual(await store.getMetadata('ses_a', openCode), { kind: 'review', openchamber: { goal: { id: 'g1' } } });
    await store.setMetadata('ses_a', { openchamber: { pinned: true } }, openCode);

    assert.deepEqual(sessions.get('ses_a'), { kind: 'review', openchamber: { goal: { id: 'g1' }, pinned: true } });
    assert.deepEqual(await store.readMetadata(), { ses_b: { x: 1 } });
  });
});

describe('mergeMetadataPatch', () => {
  it('replaces non-object values and recurses into objects', () => {
    assert.deepEqual(mergeMetadataPatch({ a: { b: 1, c: 2 }, d: 'x' }, { a: { b: null, e: 3 }, d: ['y'] }), {
      a: { c: 2, e: 3 },
      d: ['y'],
    });
  });
});

describe('overlaySessionResponseBody', () => {
  const archived = { ses_a: 1234 };
  const stored = { ses_a: { openchamber: { pinned: true } } };

  it('folds archive time and stored metadata onto list and detail envelopes', () => {
    const list: JsonValue = {
      data: [
        { id: 'ses_a', time: { created: 1 }, metadata: { seed: 1 } },
        { id: 'ses_b', time: { created: 2, archived: 99 } },
        { id: 'ses_c', time: { created: 3, archived: 77 } },
      ],
      cursor: {},
    };
    assert.deepEqual(overlaySessionResponseBody(list, { ...archived, ses_b: null }, stored), {
      data: [
        { id: 'ses_a', time: { created: 1, archived: 1234 }, metadata: { seed: 1, openchamber: { pinned: true } } },
        // An explicit unarchive drops the stamp OpenCode still carries.
        { id: 'ses_b', time: { created: 2 } },
        // A session the file does not mention keeps what OpenCode says (migrated v1 archive).
        { id: 'ses_c', time: { created: 3, archived: 77 } },
      ],
      cursor: {},
    });
    assert.deepEqual(overlaySessionResponseBody({ data: { id: 'ses_a', time: {} } }, archived, null), {
      data: { id: 'ses_a', time: { archived: 1234 } },
    });
  });

  it('serves turns that ended before the unread baseline as seen', () => {
    const list: JsonValue = {
      data: [
        { id: 'ses_old', time: { created: 1, idle: 100 } },
        { id: 'ses_new', time: { created: 1, idle: 900, viewed: 50 } },
      ],
    };
    assert.deepEqual(overlaySessionResponseBody(list, null, null, 500), {
      data: [
        { id: 'ses_old', time: { created: 1, idle: 100, viewed: 100 } },
        { id: 'ses_new', time: { created: 1, idle: 900, viewed: 50 } },
      ],
    });
  });

  it('leaves the body alone when nothing is known', () => {
    const body = { data: [{ id: 'ses_a', time: { archived: 7 } }] };
    assert.equal(overlaySessionResponseBody(body, null, null), body);
    assert.equal(overlaySessionResponseBody('not json', archived, stored), 'not json');
  });

  it('matches only the list and single-record session paths', () => {
    assert.equal(isSessionRecordPath('/api/session'), true);
    assert.equal(isSessionRecordPath('/api/session/ses_a'), true);
    assert.equal(isSessionRecordPath('/api/session/ses_a/message'), false);
  });
});
