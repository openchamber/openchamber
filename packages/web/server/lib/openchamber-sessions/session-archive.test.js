import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createArchiveStore } from './archive-store.js';
import { createOpenCodeClient } from './opencode-client.js';
import { createOpenCodeSessionArchive, createSessionArchive } from './session-archive.js';

const tempDirs = [];

const makeStore = (entries) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-session-archive-'));
  tempDirs.push(dataDir);
  if (entries) fs.writeFileSync(path.join(dataDir, 'sessions-archive.json'), JSON.stringify(entries));
  return createArchiveStore({ dataDir });
};

afterEach(() => {
  while (tempDirs.length > 0) fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tagged = (tag) => Object.assign(new Error(tag), { _tag: tag });

/**
 * OpenCode as `session-archive.js` sees it: `failures` maps a session to an
 * error tag for every call.
 */
const fakeOpenCode = ({ failures = {}, archived = {} } = {}) => {
  const state = { ...archived };
  const log = [];
  return {
    state,
    log,
    setArchived: vi.fn(async (id, value) => {
      if (failures[id]) throw tagged(failures[id]);
      log.push(['set', id, value]);
      state[id] = value ? 1 : null;
    }),
    readArchivedAt: vi.fn(async (id) => {
      if (failures[id] === 'Unavailable') throw tagged('Unavailable');
      return id in state ? state[id] : undefined;
    }),
    remove: vi.fn(async (id) => {
      if (!(id in state)) return 'missing';
      log.push(['remove', id]);
      delete state[id];
      return 'removed';
    }),
    stopShells: vi.fn(),
    interrupt: vi.fn(),
  };
};

describe('session archive', () => {
  it('keeps batch indices and calls for sparse id arrays', async () => {
    const ids = new Array(3);
    ids[0] = 'ses_a';
    ids[2] = 'ses_c';
    const openCode = fakeOpenCode();
    const archive = createSessionArchive({ store: makeStore(), openCode });
    await expect(archive.archive(ids, 1700)).resolves.toEqual({
      archived: [{ id: 'ses_a', archivedAt: 1700 }, { id: 'ses_c', archivedAt: 1700 }],
      failedIds: [],
    });
    expect(openCode.setArchived.mock.calls).toEqual([['ses_a', true], [undefined, true], ['ses_c', true]]);
  });

  it('stops the background commands and active turn of each session it archived, and of none it restores', async () => {
    const openCode = fakeOpenCode({ failures: { ses_down: 'Unavailable' } });
    const archive = createSessionArchive({ store: makeStore(), openCode });

    await archive.archive(['ses_a', 'ses_down', 'ses_b'], 1700);
    await archive.unarchive(['ses_a']);

    expect(openCode.interrupt.mock.calls).toEqual([['ses_a'], ['ses_b']]);
    expect(openCode.stopShells.mock.calls).toEqual([['ses_a'], ['ses_b']]);
  });

  it('warns instead of throwing when interrupting an archived session fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const interrupt = vi.fn().mockRejectedValueOnce(new Error('not running'));
    const openCode = createOpenCodeSessionArchive({
      clientFor: () => ({ session: { interrupt } }),
    });

    openCode.interrupt('ses_idle');
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));

    expect(interrupt.mock.calls).toEqual([[{ sessionID: 'ses_idle' }]]);
  });

  it.each([NaN, Infinity, 900, '900', {}, null])('keeps the number-only archive predicate for %j', async (value) => {
    const archive = createSessionArchive({ store: makeStore(), openCode: fakeOpenCode({ archived: { ses_a: value } }) });
    await expect(archive.isArchived('ses_a')).resolves.toBe(typeof value === 'number');
  });

  it('deletes a session only while it is still archived before the cutoff, after a restore queued ahead of it', async () => {
    const openCode = fakeOpenCode({ archived: { ses_old: 100, ses_restored: 100, ses_recent: 900, ses_active: null } });
    const archive = createSessionArchive({ store: makeStore(), openCode });

    const restore = archive.unarchive(['ses_restored']);
    const outcomes = await Promise.all(['ses_old', 'ses_restored', 'ses_recent', 'ses_active', 'ses_gone']
      .map((id) => archive.deleteIfArchivedBefore(id, 500, '/repo')));
    await restore;

    expect(outcomes).toEqual(['deleted', 'kept', 'kept', 'kept', 'missing']);
    expect(openCode.remove.mock.calls).toEqual([['ses_old', '/repo']]);
    expect(Object.keys(openCode.state).sort()).toEqual(['ses_active', 'ses_recent', 'ses_restored']);
  });

  it('restores with a condition checked in the session\'s turn, and reports a write that throws as failed', async () => {
    const openCode = fakeOpenCode({ archived: { ses_a: 100 } });
    const store = makeStore();
    const archive = createSessionArchive({ store, openCode });
    const earlier = Promise.withResolvers();
    let allowed = true;
    void archive.runForSession('ses_a', () => earlier.promise);
    const refused = archive.unarchiveIf('ses_a', async () => allowed);
    allowed = false;
    earlier.resolve();
    await expect(refused).resolves.toBe('refused');
    expect(openCode.setArchived).not.toHaveBeenCalled();

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(store, 'forget').mockRejectedValueOnce(new Error('disk full'));
    await expect(archive.unarchiveIf('ses_a', async () => true)).resolves.toBe('failed');
    await expect(archive.unarchiveIf('ses_a', async () => true)).resolves.toBe('restored');
    expect(openCode.state.ses_a).toBeNull();
  });

  it('keeps a session restored by a batch longer than the OpenCode call limit when its delete arrives later', async () => {
    const ids = Array.from({ length: 8 }, (_, index) => `ses_${index}`);
    const openCode = fakeOpenCode({ archived: Object.fromEntries(ids.map((id) => [id, 100])) });
    const pushes = [];
    openCode.setArchived.mockImplementation(async (id, value) => {
      await new Promise((resolve) => pushes.push(resolve));
      openCode.state[id] = value ? 1 : null;
    });
    const archive = createSessionArchive({ store: makeStore(), openCode });

    const restore = archive.unarchive(ids);
    await vi.waitFor(() => expect(pushes).toHaveLength(6));
    const late = archive.deleteIfArchivedBefore('ses_7', 500, '/repo');
    while (pushes.length > 0) {
      pushes.shift()();
      await vi.waitFor(() => expect(pushes.length > 0 || openCode.setArchived.mock.calls.length === ids.length).toBe(true));
    }

    await expect(restore).resolves.toEqual({ restored: ids.map((id) => ({ id, archivedAt: null })), failedIds: [] });
    await expect(late).resolves.toBe('kept');
    expect(openCode.remove).not.toHaveBeenCalled();
  });

  it('deletes nothing while the legacy overlay, which may hold a restore, cannot be read', async () => {
    const openCode = fakeOpenCode({ archived: { ses_old: 100 } });
    const store = makeStore();
    store.getAll = async () => { throw new Error('Could not read the legacy session archive overlay'); };
    const archive = createSessionArchive({ store, openCode });

    await expect(archive.deleteIfArchivedBefore('ses_old', 500, undefined)).rejects.toThrow('legacy session archive');
    expect(openCode.remove).not.toHaveBeenCalled();
  });

  it('archives on OpenCode and stays quiet when the file had nothing to say', async () => {
    const store = makeStore();
    const announce = vi.fn();
    const openCode = fakeOpenCode();
    const archive = createSessionArchive({ store, openCode, announce });

    await expect(archive.archive(['ses_a'], 1700)).resolves.toEqual({ archived: [{ id: 'ses_a', archivedAt: 1700 }], failedIds: [] });
    expect(openCode.state.ses_a).toBe(1);
    expect(announce).not.toHaveBeenCalled();
  });

  it('announces a restore that only drops a file entry, since OpenCode has nothing to announce', async () => {
    const store = makeStore({ ses_a: 500 });
    const announce = vi.fn();
    const archive = createSessionArchive({ store, openCode: fakeOpenCode(), announce });

    await archive.unarchive(['ses_a']);
    await expect(store.getAll()).resolves.toEqual({});
    expect(announce.mock.calls).toEqual([['ses_a', null]]);
  });

  it('keeps the file entry when OpenCode refuses, and reports the session failed', async () => {
    const store = makeStore({ ses_a: 500 });
    const announce = vi.fn();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const archive = createSessionArchive({ store, openCode: fakeOpenCode({ failures: { ses_a: 'UnknownError' } }), announce });

    await expect(archive.unarchive(['ses_a'])).resolves.toEqual({ restored: [], failedIds: ['ses_a'] });
    await expect(store.getAll()).resolves.toEqual({ ses_a: 500 });
    expect(announce).not.toHaveBeenCalled();
  });

  it('migrates the legacy file in one pass and keeps what failed for the next start', async () => {
    const store = makeStore({ ses_live: 100, ses_restored: null, ses_missing: 400, ses_flaky: 500 });
    const openCode = fakeOpenCode({ failures: { ses_missing: 'SessionNotFoundError', ses_flaky: 'UnknownError' } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const archive = createSessionArchive({ store, openCode });

    await expect(archive.migrateLegacy()).resolves.toBe(1);

    expect(openCode.log).toEqual(expect.arrayContaining([
      ['set', 'ses_live', true],
      ['set', 'ses_restored', false],
    ]));
    await expect(store.getAll()).resolves.toEqual({ ses_flaky: 500 });
  });

  it('does not let a migration push land after the user changed the session', async () => {
    const store = makeStore({ ses_a: 100 });
    let release;
    const openCode = fakeOpenCode();
    openCode.setArchived.mockImplementationOnce(async (id, value) => {
      await new Promise((resolve) => { release = resolve; });
      openCode.state[id] = value ? 1 : null;
    });
    const archive = createSessionArchive({ store, openCode });

    const restoring = archive.unarchive(['ses_a']);
    const migrating = archive.migrateLegacy();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    await expect(restoring).resolves.toEqual({ restored: [{ id: 'ses_a', archivedAt: null }], failedIds: [] });
    await expect(migrating).resolves.toBe(0);

    // The migration found the entry gone and pushed nothing of its own.
    expect(openCode.setArchived.mock.calls).toEqual([['ses_a', false]]);
    expect(openCode.state.ses_a).toBeNull();
  });

  it('answers from the file first, then OpenCode, and calls an unknown answer active', async () => {
    const store = makeStore({ ses_file: 500, ses_restored: null });
    const openCode = fakeOpenCode({ archived: { ses_upstream: 900, ses_restored: 800 }, failures: { ses_down: 'Unavailable' } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const archive = createSessionArchive({ store, openCode });

    await expect(archive.archivedAt('ses_file')).resolves.toBe(500);
    await expect(archive.archivedAt('ses_restored')).resolves.toBeNull();
    await expect(archive.archivedAt('ses_upstream')).resolves.toBe(900);
    await expect(archive.isArchived('ses_unknown')).resolves.toBe(false);
    await expect(archive.isArchived('ses_down')).resolves.toBe(false);
    expect(openCode.readArchivedAt).not.toHaveBeenCalledWith('ses_file');
  });

  it('tells archived, active and unknown apart for a caller that would wake the session', async () => {
    const store = makeStore({ ses_file: 500, ses_restored: null });
    const openCode = fakeOpenCode({ archived: { ses_upstream: 900, ses_active: null }, failures: { ses_down: 'Unavailable' } });
    const archive = createSessionArchive({ store, openCode });
    const { signal } = new AbortController();

    await expect(archive.archiveState('ses_file')).resolves.toBe('archived');
    await expect(archive.archiveState('ses_restored')).resolves.toBe('active');
    await expect(archive.archiveState('ses_upstream', { signal })).resolves.toBe('archived');
    await expect(archive.archiveState('ses_active')).resolves.toBe('active');
    // OpenCode does not know it: nothing to wake, the delivery hears 404.
    await expect(archive.archiveState('ses_unknown')).resolves.toBe('active');
    await expect(archive.archiveState('ses_down')).resolves.toBe('unknown');
    expect(openCode.readArchivedAt).toHaveBeenCalledWith('ses_upstream', { signal });
  });

  it('cancels a stalled OpenCode read through the caller\'s signal, and calls it unknown', async () => {
    const entered = Promise.withResolvers();
    vi.stubGlobal('fetch', vi.fn(async (_input, init) => {
      entered.resolve(init.signal);
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    }));
    const archive = createSessionArchive({
      store: makeStore(),
      openCode: createOpenCodeSessionArchive({ clientFor: () => createOpenCodeClient({ baseUrl: 'http://opencode.test', headers: {} }) }),
    });
    const controller = new AbortController();
    const state = archive.archiveState('ses_hanging', { signal: controller.signal });
    const signal = await entered.promise;
    controller.abort(new DOMException('Archive read timed out', 'TimeoutError'));
    await expect(state).resolves.toBe('unknown');
    expect(signal.aborted).toBe(true);
  });
});
