import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createOpenCodeSessionMetadata, createSessionMetadataStore, mergeMetadataPatch } from './session-metadata-store.js';

const tempDirs = [];

const makeDataDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-metadata-'));
  tempDirs.push(dir);
  return dir;
};


afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('mergeMetadataPatch', () => {
  it('merges nested objects key by key instead of replacing them', () => {
    const current = { openchamber: { goal: { id: 'g1', status: 'active' }, assist: { recap: 'r' } } };
    const merged = mergeMetadataPatch(current, { openchamber: { goal: { status: 'complete' } } });

    expect(merged).toEqual({
      openchamber: { goal: { id: 'g1', status: 'complete' }, assist: { recap: 'r' } },
    });
    // The input is untouched: callers keep whatever they already held.
    expect(current.openchamber.goal.status).toBe('active');
  });

  it('deletes a key when its patch value is null', () => {
    expect(mergeMetadataPatch({ a: 1, b: 2 }, { b: null })).toEqual({ a: 1 });
    expect(mergeMetadataPatch({ openchamber: { goal: {}, assist: {} } }, { openchamber: { assist: null } }))
      .toEqual({ openchamber: { goal: {} } });
  });

  it('replaces arrays and scalars rather than merging into them', () => {
    expect(mergeMetadataPatch({ pins: ['a', 'b'] }, { pins: ['c'] })).toEqual({ pins: ['c'] });
    expect(mergeMetadataPatch({ a: { nested: true } }, { a: 'flat' })).toEqual({ a: 'flat' });
  });

  it('treats a missing or non-object base as empty', () => {
    expect(mergeMetadataPatch(undefined, { a: 1 })).toEqual({ a: 1 });
    expect(mergeMetadataPatch('nope', { a: 1 })).toEqual({ a: 1 });
    expect(mergeMetadataPatch({ a: 1 }, 'nope')).toEqual({ a: 1 });
  });

  it('keeps unchecked retained values and merges dictionary names without treating inherited members as records', () => {
    const retained = new Map([['key', 'value']]);
    const merged = mergeMetadataPatch({ retained }, { constructor: { active: true }, toString: { active: true } });
    expect(merged.retained).toBe(retained);
    expect(merged.constructor).toEqual({ active: true });
    expect(merged.toString).toEqual({ active: true });
  });
});

const legacyFile = (dataDir) => path.join(dataDir, 'sessions-metadata.json');
const writeLegacy = (dataDir, content) => {
  fs.writeFileSync(legacyFile(dataDir), JSON.stringify(content));
};

const notFound = () => Object.assign(new Error('Session not found'), { _tag: 'SessionNotFoundError' });

/**
 * OpenCode's side: records by session id. A `write` replaces the whole object,
 * which is what `PATCH /api/session/{id}` does with `metadata`.
 */
const createFakeOpenCode = (records = {}) => {
  const sessions = new Map(Object.entries(records));
  const fake = {
    sessions,
    writes: [],
    failRead: null,
    failWrite: null,
    read: vi.fn(async (id) => {
      if (fake.failRead) throw fake.failRead;
      return sessions.has(id) ? structuredClone(sessions.get(id)) : null;
    }),
    write: vi.fn(async (id, metadata) => {
      // Yield first so concurrent writers really overlap.
      await Promise.resolve();
      if (fake.failWrite) throw fake.failWrite;
      if (!sessions.has(id)) throw notFound();
      fake.writes.push([id, metadata]);
      sessions.set(id, structuredClone(metadata));
    }),
  };
  return fake;
};

const makeStore = (openCode, dataDir = makeDataDir()) => ({
  dataDir,
  store: createSessionMetadataStore({ dataDir, openCode }),
});

describe('createSessionMetadataStore', () => {
  it('hides inherited lead data from readers but lets cleanup see the original marker', async () => {
    const lead = { at: 1 };
    const metadata = { custom: 2, openchamber: { lead, kind: 'subagent' } };
    const update = vi.fn();
    const openCode = createOpenCodeSessionMetadata({
      buildOpenCodeUrl: () => 'http://localhost', getOpenCodeAuthHeaders: () => ({}),
      createOpenCodeClient: () => ({ session: { get: async () => ({ parentID: 'parent', metadata }), update } }),
    });
    const { store } = makeStore(openCode);
    const visible = { custom: 2, openchamber: { kind: 'subagent' } };
    expect(await store.get('child')).toEqual(visible);
    expect(update).not.toHaveBeenCalled();
    await store.updateSessionMetadata('child', current => {
      expect(current.openchamber.lead).toEqual(lead);
      return { openchamber: { lead: null } };
    });
    expect(update).toHaveBeenCalledWith({ sessionID: 'child', metadata: visible });
  });
  it('keeps legacy session ids that name object prototype members', async () => {
    const dataDir = makeDataDir();
    writeLegacy(dataDir, { ['__proto__']: { kept: true }, constructor: { kept: true } });
    const store = createSessionMetadataStore({ dataDir, openCode: createFakeOpenCode() });
    expect(await store.get('__proto__')).toEqual({ kept: true });
    expect(await store.get('constructor')).toEqual({ kept: true });
  });
  it('cancels one reader while shared legacy loading continues for another', async () => {
    const load = Promise.withResolvers();
    const openCode = createFakeOpenCode({ ses_1: { ready: true } });
    const store = createSessionMetadataStore({
      dataDir: makeDataDir(), openCode,
      fsPromises: { ...fs.promises, readFile: async () => load.promise },
    });
    const controller = new AbortController();
    const cancelled = store.get('ses_1', { signal: controller.signal }).catch((error) => error);
    const other = store.get('ses_1');
    controller.abort(new DOMException('Cleanup timed out', 'TimeoutError'));
    expect((await cancelled).name).toBe('TimeoutError');
    expect(openCode.read).not.toHaveBeenCalled();
    load.resolve('{}');
    expect(await other).toEqual({ ready: true });
  });

  it('cancels a hanging SDK session.get through the metadata store', async () => {
    const entered = Promise.withResolvers();
    vi.stubGlobal('fetch', vi.fn(async (_input, init) => {
      entered.resolve(init.signal);
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    }));
    const store = createSessionMetadataStore({
      dataDir: makeDataDir(),
      openCode: createOpenCodeSessionMetadata({
        buildOpenCodeUrl: (pathname) => `http://opencode.test${pathname}`,
        getOpenCodeAuthHeaders: () => ({}),
      }),
    });
    const controller = new AbortController();
    const result = store.get('ses_hanging', { signal: controller.signal }).catch((error) => error);
    const signal = await entered.promise;
    expect(signal).toBeDefined();
    controller.abort(new DOMException('Cleanup timed out', 'TimeoutError'));
    expect(await result).toBeInstanceOf(Error);
    expect(signal.aborted).toBe(true);
  });

  it('reads metadata from OpenCode, and a session OpenCode does not know as empty', async () => {
    const openCode = createFakeOpenCode({ ses_1: { openchamber: { goal: { id: 'g1' } } } });
    const { store } = makeStore(openCode);

    await expect(store.get('ses_1')).resolves.toEqual({ openchamber: { goal: { id: 'g1' } } });
    await expect(store.get('ses_missing')).resolves.toEqual({});
  });

  it('surfaces a failed read instead of answering empty', async () => {
    const openCode = createFakeOpenCode({ ses_1: { a: 1 } });
    openCode.failRead = new Error('connection refused');
    const { store } = makeStore(openCode);

    await expect(store.get('ses_1')).rejects.toThrow('connection refused');
  });

  it('merges a patch onto the OpenCode record and writes the whole result back', async () => {
    const openCode = createFakeOpenCode({
      ses_1: { openchamber: { kind: 'review', assist: { recap: 'r' } } },
    });
    const { store } = makeStore(openCode);

    const merged = await store.setSessionMetadata('ses_1', { openchamber: { goal: { status: 'active' } } });

    expect(merged).toEqual({ openchamber: { kind: 'review', assist: { recap: 'r' }, goal: { status: 'active' } } });
    expect(openCode.sessions.get('ses_1')).toEqual(merged);
    await store.setSessionMetadata('ses_1', { openchamber: { assist: null } });
    expect(openCode.sessions.get('ses_1')).toEqual({ openchamber: { kind: 'review', goal: { status: 'active' } } });
  });

  it('stamps Done with its own clock and drops a waiting sign the client had not seen', async () => {
    const turnSigns = { forMessageID: 'msg_a', at: 900, waits_reader: true };
    const openCode = createFakeOpenCode({ ses_1: { openchamber: { work: { state: 'open', openedAt: 1 }, turnSigns, pinned: { at: 1 } } } });
    const store = createSessionMetadataStore({ dataDir: makeDataDir(), openCode, now: () => 1_000 });

    await store.setSessionMetadata('ses_1', { openchamber: { work: { state: 'done', doneAt: 5 } } });
    expect(openCode.sessions.get('ses_1')).toEqual({ openchamber: { work: { state: 'done', openedAt: 1, doneAt: 1_000 }, pinned: { at: 1 } } });

    // A question asked after Done stays through unrelated writes and through Track.
    await store.updateSessionMetadata('ses_1', () => ({ openchamber: { turnSigns } }));
    await store.setSessionMetadata('ses_1', { openchamber: { pinned: null } });
    await store.setSessionMetadata('ses_1', { openchamber: { work: { state: 'open', openedAt: 2, doneAt: null } } });
    expect(openCode.sessions.get('ses_1')).toEqual({ openchamber: { work: { state: 'open', openedAt: 2 }, turnSigns } });
  });

  it('keeps both of two concurrent patches to the same session', async () => {
    const openCode = createFakeOpenCode({ ses_1: {} });
    const { store } = makeStore(openCode);

    await Promise.all([
      store.setSessionMetadata('ses_1', { openchamber: { goal: { status: 'active' } } }),
      store.setSessionMetadata('ses_1', { openchamber: { assist: { recap: 'r' } } }),
    ]);

    expect(openCode.sessions.get('ses_1')).toEqual({
      openchamber: { goal: { status: 'active' }, assist: { recap: 'r' } },
    });
  });

  it('writes nothing when the current record cannot be read or the session is gone', async () => {
    const openCode = createFakeOpenCode({ ses_1: { keep: true } });
    const { store } = makeStore(openCode);

    openCode.failRead = new Error('timeout');
    await expect(store.setSessionMetadata('ses_1', { a: 1 })).rejects.toThrow('timeout');
    openCode.failRead = null;
    await expect(store.setSessionMetadata('ses_missing', { a: 1 })).rejects.toThrow('not found');
    await expect(store.updateSessionMetadata('ses_missing', () => ({ a: 1 }))).rejects.toMatchObject({ _tag: 'SessionNotFoundError' });

    expect(openCode.write).not.toHaveBeenCalled();
    expect(openCode.sessions.get('ses_1')).toEqual({ keep: true });
  });

  it('decides a conditional patch against the record as it is at write time', async () => {
    const openCode = createFakeOpenCode({ ses_1: { openchamber: { work: { state: 'open' } } } });
    const { store } = makeStore(openCode);
    const closeUnlessDone = (current) => (current.openchamber?.work?.state === 'done'
      ? null
      : { openchamber: { work: { state: 'done' } } });

    // Queued behind the first write, the second decision sees its result.
    const [first, second] = await Promise.all([
      store.updateSessionMetadata('ses_1', closeUnlessDone),
      store.updateSessionMetadata('ses_1', closeUnlessDone),
    ]);

    expect(first).toEqual({ metadata: { openchamber: { work: { state: 'done' } } }, changed: true });
    expect(second.changed).toBe(false);
    expect(openCode.write).toHaveBeenCalledTimes(1);
  });

  it('counts fields another module still holds as part of the record: reads show them and the next write stores them', async () => {
    const openCode = createFakeOpenCode({ ses_1: { a: 1 }, ses_2: { a: 1 } });
    const withStoredFields = async (sessionID, metadata) => (sessionID === 'ses_1' ? { ...metadata, held: true } : metadata);
    const store = createSessionMetadataStore({ dataDir: makeDataDir(), openCode, withStoredFields });

    await expect(store.get('ses_1')).resolves.toEqual({ a: 1, held: true });
    await expect(store.updateSessionMetadata('ses_1', () => null)).resolves.toEqual({ metadata: { a: 1, held: true }, changed: false });
    expect(openCode.write).not.toHaveBeenCalled();

    await store.setSessionMetadata('ses_1', { b: 2 });
    await store.setSessionMetadata('ses_2', { b: 2 });
    expect(openCode.sessions.get('ses_1')).toEqual({ a: 1, b: 2, held: true });
    expect(openCode.sessions.get('ses_2')).toEqual({ a: 1, b: 2 });
  });

  describe('legacy sessions-metadata.json', () => {
    it('serves only object entries from a mixed legacy file and writes none of them by itself', async () => {
      const openCode = createFakeOpenCode({
        ses_ok: {}, ses_list: { keep: true }, ses_text: { keep: true }, ses_null: { keep: true },
      });
      const dataDir = makeDataDir();
      writeLegacy(dataDir, { ses_ok: { a: 1 }, ses_list: ['a'], ses_text: 'nope', ses_null: null });
      const { store } = makeStore(openCode, dataDir);

      await expect(store.listUnmigrated()).resolves.toEqual({ ses_ok: { a: 1 } });
      await expect(store.get('ses_ok')).resolves.toEqual({ a: 1 });
      expect(openCode.write).not.toHaveBeenCalled();
    });

    it('serves a legacy entry over the OpenCode record until it is migrated', async () => {
      const openCode = createFakeOpenCode({ ses_1: { openchamber: { kind: 'review' } } });
      const dataDir = makeDataDir();
      writeLegacy(dataDir, { ses_1: { openchamber: { kind: 'review', goal: { id: 'g1' } } } });
      const { store } = makeStore(openCode, dataDir);

      await expect(store.get('ses_1')).resolves.toEqual({ openchamber: { kind: 'review', goal: { id: 'g1' } } });
      await expect(store.listUnmigrated()).resolves.toEqual({
        ses_1: { openchamber: { kind: 'review', goal: { id: 'g1' } } },
      });
      expect(openCode.read).not.toHaveBeenCalled();
    });

    it('migrates a legacy entry on its first write, merged with the patch', async () => {
      const openCode = createFakeOpenCode({ ses_1: { stale: true }, ses_2: {} });
      const dataDir = makeDataDir();
      writeLegacy(dataDir, { ses_1: { openchamber: { goal: { id: 'g1' } } }, ses_2: { notes: ['n'] } });
      const { store } = makeStore(openCode, dataDir);

      await store.setSessionMetadata('ses_1', { openchamber: { assist: { recap: 'r' } } });

      // The legacy record is the newer one: it wins over what OpenCode held.
      expect(openCode.sessions.get('ses_1')).toEqual({ openchamber: { goal: { id: 'g1' }, assist: { recap: 'r' } } });
      expect(JSON.parse(fs.readFileSync(legacyFile(dataDir), 'utf8'))).toEqual({ ses_2: { notes: ['n'] } });
      await expect(store.listUnmigrated()).resolves.toEqual({ ses_2: { notes: ['n'] } });
    });

    it('retires the file once the last entry moved with a write to its session', async () => {
      const openCode = createFakeOpenCode({ ses_1: { stale: true }, ses_2: { stale: true } });
      const dataDir = makeDataDir();
      // `{}` is a cleared record: it must clear OpenCode's copy too.
      writeLegacy(dataDir, { ses_1: { openchamber: { goal: { id: 'g1' } } }, ses_2: {} });
      const { store } = makeStore(openCode, dataDir);

      await store.setSessionMetadata('ses_1', { a: 1 });
      await store.updateSessionMetadata('ses_2', () => ({ b: 2 }));

      expect(openCode.sessions.get('ses_1')).toEqual({ openchamber: { goal: { id: 'g1' } }, a: 1 });
      expect(openCode.sessions.get('ses_2')).toEqual({ b: 2 });
      expect(fs.existsSync(legacyFile(dataDir))).toBe(false);
      expect(fs.existsSync(`${legacyFile(dataDir)}.migrated`)).toBe(true);
      await expect(store.listUnmigrated()).resolves.toEqual({});
    });

    it('keeps an entry OpenCode could not take for the next write', async () => {
      const openCode = createFakeOpenCode({ ses_1: {} });
      const dataDir = makeDataDir();
      writeLegacy(dataDir, { ses_1: { a: 1 } });
      const { store } = makeStore(openCode, dataDir);

      openCode.failWrite = new Error('connection refused');
      await expect(store.setSessionMetadata('ses_1', { b: 2 })).rejects.toThrow('connection refused');
      expect(JSON.parse(fs.readFileSync(legacyFile(dataDir), 'utf8'))).toEqual({ ses_1: { a: 1 } });
      await expect(store.get('ses_1')).resolves.toEqual({ a: 1 });

      openCode.failWrite = null;
      await store.setSessionMetadata('ses_1', { b: 2 });
      expect(openCode.sessions.get('ses_1')).toEqual({ a: 1, b: 2 });
    });

    it('moves a malformed file aside and has nothing to migrate', async () => {
      const openCode = createFakeOpenCode({ ses_1: { a: 1 } });
      const dataDir = makeDataDir();
      fs.writeFileSync(legacyFile(dataDir), '{ not json');
      const { store } = makeStore(openCode, dataDir);

      await expect(store.get('ses_1')).resolves.toEqual({ a: 1 });
      expect(fs.readdirSync(dataDir).some((name) => name.startsWith('sessions-metadata.json.corrupt-'))).toBe(true);
    });

    it('refuses to write while the file cannot be read, then recovers', async () => {
      const openCode = createFakeOpenCode({ ses_1: {} });
      const dataDir = makeDataDir();
      const readFile = vi.fn(async () => {
        throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      });
      const store = createSessionMetadataStore({
        dataDir,
        openCode,
        fsPromises: { ...fs.promises, readFile },
      });

      await expect(store.setSessionMetadata('ses_1', { a: 1 })).rejects.toThrow('permission denied');
      expect(openCode.write).not.toHaveBeenCalled();

      readFile.mockImplementation(async () => {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      });
      await expect(store.setSessionMetadata('ses_1', { a: 1 })).resolves.toEqual({ a: 1 });
    });
  });
});
