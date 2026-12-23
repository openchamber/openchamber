import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { logicalKey, toBase64Url } from '@openchamber/account-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeCompression } from './compression.js';
import type { Checkpoint } from './engine.js';
import { createObjectCodec } from './object-codec.js';
import { startFakeSyncServer, type FakeSyncServer } from './test-support/fake-sync-server.js';
import type { FolderAdapterHooks } from './test-support/folder-adapter.js';
import { createInstance, type SyncInstance } from './test-support/instance.js';
import { createTestKeys, newSharedKeyring, type SharedKeyring } from './test-support/test-keys.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const NAMESPACE = 'sync-test';

let server: FakeSyncServer;
let shared: SharedKeyring;
let roots: string[];

beforeEach(async () => {
  server = await startFakeSyncServer();
  shared = newSharedKeyring();
  roots = [];
});

afterEach(async () => {
  await server.close();
  await Promise.all(roots.map((root) => fs.rm(root, { recursive: true, force: true })));
});

const makeInstance = async (name: string, hooks: FolderAdapterHooks = {}, checkpoint?: (point: Checkpoint) => Promise<void>): Promise<SyncInstance> => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `oc-sync-${name}-`));
  roots.push(root);
  const deviceId = `device_${name}_00000000000`;
  const config = {
    url: server.url, token: server.addDevice(deviceId), deviceId, shared,
    dataDir: path.join(root, 'data'), folder: path.join(root, 'folder'), hooks, checkpoint,
  };
  await fs.mkdir(config.folder, { recursive: true });
  return createInstance(config);
};

const statusOf = (instance: SyncInstance) => instance.engine.status().namespaces[NAMESPACE];

const oidOf = async (key: string) => createObjectCodec(createTestKeys('device_probe_00000000000', shared), nodeCompression).oidFor(NAMESPACE, key);

describe('two instances converge', () => {
  it('carries creates, edits and deletes both ways', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/notes.md', 'hello');
    await a.write('p1/nested/deep.txt', 'deep');
    await a.sync();
    await b.sync();
    expect(await b.files()).toEqual({ 'p1/nested/deep.txt': 'deep', 'p1/notes.md': 'hello' });

    await b.write('p1/notes.md', 'hello from b');
    await b.sync();
    await a.sync();
    expect(await a.read('p1/notes.md')).toBe('hello from b');

    await a.remove('p1/nested/deep.txt');
    await a.sync();
    await b.sync();
    expect(await b.files()).toEqual({ 'p1/notes.md': 'hello from b' });
    expect(statusOf(a)?.state).toBe('idle');
    expect(statusOf(b)?.state).toBe('idle');
  });

  it('keeps simultaneous edits to different items', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/x.md', 'x1');
    await a.write('p1/y.md', 'y1');
    await a.sync();
    await b.sync();
    await a.write('p1/x.md', 'x2 from a');
    await b.write('p1/y.md', 'y2 from b');
    await a.sync();
    await b.sync();
    await a.sync();
    expect(await a.files()).toEqual({ 'p1/x.md': 'x2 from a', 'p1/y.md': 'y2 from b' });
    expect(await b.files()).toEqual(await a.files());
  });

  it('merges edits to different lines of the same item', async () => {
    const a = await makeInstance('a', { mergeText: true });
    const b = await makeInstance('b', { mergeText: true });
    await a.write('p1/plan.md', 'one\ntwo\nthree\nfour\n');
    await a.sync();
    await b.sync();
    await a.write('p1/plan.md', 'ONE from a\ntwo\nthree\nfour\n');
    await b.write('p1/plan.md', 'one\ntwo\nthree\nFOUR from b\n');
    await a.sync();
    await b.sync();
    await a.sync();
    expect(await b.read('p1/plan.md')).toBe('ONE from a\ntwo\nthree\nFOUR from b\n');
    expect(await a.read('p1/plan.md')).toBe('ONE from a\ntwo\nthree\nFOUR from b\n');
  });

  it('merges an edit made between the scan and the apply instead of overwriting it', async () => {
    const a = await makeInstance('a', { mergeText: true });
    const b = await makeInstance('b', { mergeText: true });
    await a.write('p1/plan.md', 'alpha\nbeta\ngamma\n');
    await a.sync();
    await b.sync();
    await a.write('p1/plan.md', 'ALPHA from a\nbeta\ngamma\n');
    await a.sync();
    let edited = false;
    b.adapter.hooks.beforeApply = async () => {
      if (edited) return;
      edited = true;
      await b.write('p1/plan.md', 'alpha\nbeta\nGAMMA typed on b during the round\n');
    };
    await b.sync();
    expect(edited).toBe(true);
    expect(await b.read('p1/plan.md')).toBe('ALPHA from a\nbeta\nGAMMA typed on b during the round\n');
    await a.sync();
    expect(await a.read('p1/plan.md')).toBe('ALPHA from a\nbeta\nGAMMA typed on b during the round\n');
  });
});

describe('safety', () => {
  it('keeps an edit made while the round was pulling', async () => {
    const a = await makeInstance('a');
    let typeDuringPull: (() => Promise<void>) | null = null;
    const b = await makeInstance('b', {}, async (point) => {
      if (point !== 'scanned' || !typeDuringPull) return;
      const edit = typeDuringPull;
      typeDuringPull = null;
      await edit();
    });
    await a.write('p1/note.md', 'first');
    await a.sync();
    await b.sync();
    await b.sync();
    await a.write('p1/note.md', 'second, from a');
    await a.sync();
    typeDuringPull = () => b.write('p1/note.md', 'typed on b while it was pulling');
    await b.sync();
    expect(await b.read('p1/note.md')).toBe('typed on b while it was pulling');
    await a.sync();
    expect(await a.read('p1/note.md')).toBe('typed on b while it was pulling');
  });

  it('deletes nothing when the store cannot be listed', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    for (const name of ['one', 'two', 'three']) await a.write(`p1/${name}.md`, name);
    await a.sync();
    await b.sync();
    a.adapter.hooks.failList = true;
    await a.sync();
    expect(statusOf(a)?.state).toBe('error');
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(0);
    await b.sync();
    expect(Object.keys(await b.files())).toHaveLength(3);
  });

  it('deletes nothing when a whole scope leaves this machine', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/stays.md', 'stays');
    await a.write('p2/elsewhere.md', 'only the folder left b');
    await a.sync();
    await b.sync();
    await fs.rm(path.join(b.config.folder, 'p2'), { recursive: true });
    await b.sync();
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(0);
    await a.sync();
    expect(await a.read('p2/elsewhere.md')).toBe('only the folder left b');
  });

  it('holds an unsent edit and incoming changes while its store cannot be read', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/held.md', 'original');
    await a.write('p2/other.md', 'other');
    await a.sync();
    await b.sync();
    await a.write('p1/held.md', 'an unsent edit on a');
    await a.engine.syncNamespace(NAMESPACE, 'pull-only');
    a.adapter.hooks.unreadableScopes = new Set(['p1']);
    await b.write('p1/held.md', 'b edits the same item, longer');
    await b.sync();
    await a.write('p2/other.md', 'other still syncs');
    await a.sync();
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(0);
    expect(statusOf(a)?.deferred.map((entry) => entry.key)).toEqual([logicalKey('p1', 'held.md')]);
    await b.sync();
    expect(await b.read('p2/other.md')).toBe('other still syncs');
    expect(await b.read('p1/held.md')).toBe('b edits the same item, longer');
    a.adapter.hooks.unreadableScopes = new Set();
    await a.sync();
    await b.sync();
    expect(await a.read('p1/held.md')).toBe(await b.read('p1/held.md'));
  });

  it('holds a deletion seen in a pull-only round once its store cannot be read', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/kept.md', 'kept');
    await a.write('p1/gone.md', 'gone');
    await a.sync();
    await b.sync();
    await a.remove('p1/gone.md');
    await a.engine.syncNamespace(NAMESPACE, 'pull-only');
    a.adapter.hooks.unreadableScopes = new Set(['p1']);
    await a.sync();
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(0);
    a.adapter.hooks.unreadableScopes = new Set();
    await a.sync();
    await b.sync();
    expect(await b.read('p1/gone.md')).toBeNull();
  });

  it('holds a mass delete until that exact set is confirmed', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    for (let index = 0; index < 20; index++) await a.write(`p1/file-${index}.md`, `body ${index}`);
    await a.sync();
    await b.sync();
    for (let index = 0; index < 15; index++) await a.remove(`p1/file-${index}.md`);
    await a.sync();
    const held = statusOf(a);
    expect(held?.state).toBe('needs-confirmation');
    expect(held?.pendingDeletes?.keys).toHaveLength(15);
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(0);
    await b.sync();
    expect(Object.keys(await b.files())).toHaveLength(20);

    await a.engine.confirmDeletes(NAMESPACE, held?.pendingDeletes?.token ?? '');
    await a.sync();
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(15);
    await b.sync();
    expect(Object.keys(await b.files())).toHaveLength(5);
  });

  it('keeps the rest of a held mass delete held when part of it comes back', async () => {
    const a = await makeInstance('a');
    for (let index = 0; index < 20; index++) await a.write(`p1/file-${index}.md`, `body ${index}`);
    await a.sync();
    for (let index = 0; index < 15; index++) await a.remove(`p1/file-${index}.md`);
    await a.sync();
    expect(statusOf(a)?.pendingDeletes?.keys).toHaveLength(15);
    for (let index = 0; index < 5; index++) await a.write(`p1/file-${index}.md`, `body ${index}`);
    await a.sync();
    const held = statusOf(a);
    expect(held?.state).toBe('needs-confirmation');
    expect(held?.pendingDeletes?.keys).toHaveLength(10);
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(0);
    await a.engine.confirmDeletes(NAMESPACE, held?.pendingDeletes?.token ?? '');
    await a.sync();
    expect(server.rows(NAMESPACE).filter((row) => row.deleted)).toHaveLength(10);
  });

  it('defers an item whose scope is not here and applies it once the scope appears', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b', { absentScopes: new Set(['p2']) });
    await a.write('p1/here.md', 'here');
    await a.write('p2/later.md', 'later');
    await a.sync();
    await b.sync();
    expect(await b.files()).toEqual({ 'p1/here.md': 'here' });
    expect(statusOf(b)?.deferred).toEqual([{ key: logicalKey('p2', 'later.md'), title: logicalKey('p2', 'later.md'), reason: 'scope is not on this machine' }]);
    await b.sync();
    expect(await b.read('p2/later.md')).toBeNull();
    b.adapter.hooks.absentScopes = new Set();
    await b.sync();
    expect(await b.read('p2/later.md')).toBe('later');
    await b.sync();
    expect(server.rows(NAMESPACE)).toHaveLength(2);
  });

  it('rejects tampered, replayed and re-sequenced objects and shows them', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/target.md', 'version one');
    await a.sync();
    await b.sync();
    await a.write('p1/target.md', 'version two, longer');
    await a.sync();
    await b.sync();
    const oid = await oidOf(logicalKey('p1', 'target.md'));
    const current = server.rows(NAMESPACE).find((row) => row.oid === oid);
    const older = server.history(NAMESPACE).find((row) => row.oid === oid);
    if (!current?.body || !older) throw new Error('fixture rows missing');

    server.serve(NAMESPACE, older);
    await b.sync();
    const tampered = new Uint8Array(current.body);
    tampered[30] = (tampered[30] ?? 0) ^ 1;
    server.serve(NAMESPACE, { ...current, body: tampered });
    await b.sync();
    const codec = createObjectCodec(createTestKeys('device_a_00000000000', shared), nodeCompression);
    const forged = await codec.seal(NAMESPACE, {
      header: { k: logicalKey('p1', 'target.md'), s: 1, q: 2, t: Date.now(), d: 'device_a_00000000000', del: false, ct: 'application/octet-stream', m: {} },
      body: new TextEncoder().encode('a different version two'), compress: false, pad: false,
    });
    server.serve(NAMESPACE, { ...current, body: forged.envelope });
    await b.sync();
    const otherOid = await oidOf(logicalKey('p1', 'other.md'));
    server.serve(NAMESPACE, { ...current, oid: otherOid });
    await b.sync();

    expect(await b.read('p1/target.md')).toBe('version two, longer');
    expect(await b.read('p1/other.md')).toBeNull();
    expect(statusOf(b)?.rejected.map((entry) => entry.reason)).toEqual(['stale-object', 'bad-ciphertext', 'equivocation', 'bad-ciphertext']);
  });

  it('stores no plaintext and no names on the server', async () => {
    const a = await makeInstance('a');
    const marker = 'MARKER-PLAINTEXT-7731';
    await a.write('p1/secret-name-4411.md', `${marker} small`);
    await a.write('p1/big.md', `${marker} `.repeat(4000));
    await a.write('p1/random.bin', toBase64Url(crypto.getRandomValues(new Uint8Array(30_000))));
    await a.sync();
    expect(server.rows(NAMESPACE).some((row) => row.blobId)).toBe(true);
    const stored = server.storedBytes();
    expect(stored.length).toBeGreaterThanOrEqual(3);
    for (const bytes of stored) {
      expect(Buffer.from(bytes).includes(marker)).toBe(false);
      expect(Buffer.from(bytes).includes('secret-name-4411')).toBe(false);
    }
    const b = await makeInstance('b');
    await b.sync();
    expect(await b.read('p1/big.md')).toBe(`${marker} `.repeat(4000));
  });
});

describe('first sync and recovery paths', () => {
  it('asks once when both sides have data, backs up, then keeps entries from both sides', async () => {
    const a = await makeInstance('a');
    await a.write('p1/shared.md', 'from the account');
    await a.write('p1/only-a.md', 'only a');
    await a.sync();
    const b = await makeInstance('b');
    await b.write('p1/shared.md', 'from this machine');
    await b.write('p1/only-b.md', 'only b');
    await b.sync();
    expect(statusOf(b)?.state).toBe('needs-choice');
    expect(await b.read('p1/shared.md')).toBe('from this machine');
    expect(server.rows(NAMESPACE)).toHaveLength(2);

    await b.engine.chooseFirstSync('account');
    await b.sync();
    expect(await b.files()).toEqual({ 'p1/only-a.md': 'only a', 'p1/only-b.md': 'only b', 'p1/shared.md': 'from the account' });
    const backups = (await fs.readdir(path.join(b.config.dataDir, 'account-sync'))).filter((name) => name.startsWith('pre-sync-backup-'));
    expect(backups).toHaveLength(1);
    expect(await fs.readFile(path.join(b.config.dataDir, 'account-sync', backups[0] ?? '', NAMESPACE, 'p1', 'shared.md'), 'utf8')).toBe('from this machine');
    await a.sync();
    expect(await a.read('p1/only-b.md')).toBe('only b');
  });

  it('never deletes a local entry because the account holds a tombstone for it', async () => {
    const a = await makeInstance('a');
    await a.write('p1/gone.md', 'deleted on a');
    await a.write('p1/live.md', 'live');
    await a.sync();
    await a.remove('p1/gone.md');
    await a.sync();
    const b = await makeInstance('b');
    await b.write('p1/gone.md', 'still needed on b');
    await b.sync();
    await b.engine.chooseFirstSync('account');
    await b.sync();
    expect(await b.files()).toEqual({ 'p1/gone.md': 'still needed on b', 'p1/live.md': 'live' });
    await a.sync();
    expect(await a.read('p1/gone.md')).toBe('still needed on b');
  });

  it('re-uploads an item the server lost after its cursor expired', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/kept.md', 'kept');
    await a.write('p1/lost.md', 'lost on the server');
    await a.sync();
    await b.sync();
    const lostOid = await oidOf(logicalKey('p1', 'lost.md'));
    const before = server.rows(NAMESPACE).find((row) => row.oid === lostOid);
    await a.write('p1/third.md', 'third');
    await a.sync();
    server.dropRow(NAMESPACE, lostOid);
    server.setFloor(NAMESPACE, server.rows(NAMESPACE).reduce((max, row) => Math.max(max, row.version), 0));
    await b.sync();
    expect(await b.files()).toEqual({ 'p1/kept.md': 'kept', 'p1/lost.md': 'lost on the server', 'p1/third.md': 'third' });
    const restored = server.rows(NAMESPACE).find((row) => row.oid === lostOid);
    expect(restored?.version).toBeGreaterThan(before?.version ?? 0);
  });

  it('never overwrites an object written by a newer schema', async () => {
    const a = await makeInstance('a', { schemaVersion: 2 });
    const b = await makeInstance('b');
    await a.write('p1/new-format.md', 'schema two');
    await a.sync();
    await b.sync();
    expect(await b.read('p1/new-format.md')).toBeNull();
    expect(statusOf(b)?.state).toBe('needs-update');
    await b.write('p1/new-format.md', 'old build edit');
    await b.sync();
    expect(server.rows(NAMESPACE)).toHaveLength(1);
    expect(server.commits()).toBe(1);
  });
});

const POINTS: Checkpoint[] = ['scanned', 'pulled', 'apply-journaled', 'applied', 'pull-saved', 'commit-journaled', 'committed', 'push-saved'];
const registerHook = path.resolve(here, '../../../scripts/register-server-sources.mjs');
const crashRunner = path.join(here, 'test-support', 'crash-runner.ts');

const runCrashing = (instance: SyncInstance, point: Checkpoint): Promise<number | null> => new Promise((resolve, reject) => {
  const { hooks: _hooks, checkpoint: _checkpoint, ...config } = instance.config;
  const child = spawn(process.execPath, ['--import', registerHook, crashRunner, JSON.stringify(config), point], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  child.on('error', reject);
  child.on('exit', (code) => (code === 137 || code === 0 ? resolve(code) : reject(new Error(`crash runner exited ${code}: ${stderr}`))));
});

describe('a process killed at each journal point resumes without losing data', () => {
  it.each(POINTS)('killed at %s', async (point: Checkpoint) => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/a-edits.md', 'a v1');
    await a.write('p1/b-edits.md', 'b v1');
    await a.write('p1/b-deletes.md', 'doomed');
    await a.sync();
    await b.sync();
    await a.write('p1/a-edits.md', 'a v2, edited on a');
    await a.sync();
    await b.write('p1/b-edits.md', 'b v2, edited on b');
    await b.write('p1/b-creates.md', 'created on b');
    await b.remove('p1/b-deletes.md');

    expect(await runCrashing(b, point)).toBe(137);
    await b.sync();
    await b.sync();
    await a.sync();

    const expected = { 'p1/a-edits.md': 'a v2, edited on a', 'p1/b-creates.md': 'created on b', 'p1/b-edits.md': 'b v2, edited on b' };
    expect(await b.files()).toEqual(expected);
    expect(await a.files()).toEqual(expected);
    expect(server.rows(NAMESPACE)).toHaveLength(4);
    expect(statusOf(b)?.rejected).toEqual([]);
  }, 60_000);
});
