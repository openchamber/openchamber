import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { logicalKey } from '@openchamber/account-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSessionDraftsStore, type SessionDraftDependencies, type StoredDraft } from '../../session-drafts/routes.js';
import { createAdapterPair, projectScope } from '../test-support/adapter-pair.js';
import { createDraftsAdapter } from './drafts.js';

let pair: Awaited<ReturnType<typeof createAdapterPair>>;
beforeEach(async () => { pair = await createAdapterPair(); });
afterEach(async () => { await pair.close(); });

const draftKey = logicalKey(projectScope, 'draft');
const smallKey = logicalKey(projectScope, 'draft', 'att', 'small');
const largeKey = logicalKey(projectScope, 'draft', 'att', 'large');

const setup = async (name: string, present = true, fsPromises: SessionDraftDependencies['fsPromises'] = fs) => {
  const machine = await pair.machine(name, present);
  const { directory, projectId, dataDir, deviceId } = machine;
  const store = createSessionDraftsStore({
    fsPromises, path, openchamberDataDir: dataDir,
    onOpen: (): Promise<void> => host.engine.syncNamespace('drafts', 'pull-only'),
  });
  const adapter = createDraftsAdapter({ ...machine, sessionDraftsStore: store });
  const host = pair.host(dataDir, deviceId, adapter);
  return {
    ...host, ...machine, store,
    async write(text: string, attachments?: StoredDraft['attachments'], mentions?: string[]) {
      await store.importItem('draft', async (current) => ({
        type: 'draft', draft: {
          ...current, id: 'draft', directory, projectId, text, createdAt: 12, updatedAt: (current?.updatedAt ?? 11) + 1,
          mentions: mentions ?? current?.mentions ?? ['src/readme.md'], attachments: attachments ?? current?.attachments ?? [],
        }, value: undefined,
      }));
    },
    async writeAttachment(id: string, data: Uint8Array) {
      await store.importItem('draft', async () => ({ type: 'attachment', attachmentId: id, data, value: undefined }));
    },
    async remove() { await store.importItem('draft', async () => ({ type: 'draft', draft: null, value: undefined })); },
    async draft() { return (await store.readStore()).drafts[0]; },
  };
};

it('opens an imported draft with its original attachment on demand and finishes it on the other machine', async () => {
  const a = await setup('a');
  const b = await setup('b');
  const bytes = randomBytes(25_000);
  await a.write('Start on A', [{ id: 'small', kind: 'data', filename: 'small.bin', mimeType: 'application/octet-stream', size: bytes.length }]);
  await a.writeAttachment('small', bytes);
  expect((await a.adapter.list()).scopes).toEqual([{ id: projectScope, complete: true }]);
  await a.sync();
  await b.sync();
  expect(await b.draft()).toMatchObject({ directory: b.directory, projectId: b.projectId, createdAt: 12, updatedAt: 12 });
  expect((await b.adapter.read(draftKey)).item).toEqual((await a.adapter.read(draftKey)).item);
  expect(b.status()?.deferred).toContainEqual(expect.objectContaining({ key: smallKey, reason: 'lazy' }));
  await expect(fs.stat(b.store.attachmentPath('draft', 'small'))).rejects.toHaveProperty('code', 'ENOENT');
  expect(pair.server.requests.some((request) => request.startsWith('GET /v1/sync/blobs/'))).toBe(true);
  const markDirty = vi.fn();
  const stop = b.adapter.watch(markDirty);
  try {
    await b.store.openDraft('draft');
    expect(markDirty).toHaveBeenCalledWith();
  } finally { stop(); }
  expect(await b.adapter.read(smallKey)).toEqual(await a.adapter.read(smallKey));
  expect(await fs.readFile(b.store.attachmentPath('draft', 'small'))).toEqual(bytes);

  await b.write('Finished on B');
  await b.sync();
  await a.sync();
  expect(await a.draft()).toMatchObject({ text: 'Finished on B', createdAt: 12, updatedAt: 13 });
  await b.remove();
  await b.sync();
  await a.sync();
  expect(await a.draft()).toBeUndefined();
  expect(pair.server.rows('drafts').every((row) => row.deleted)).toBe(true);
});

it('restores an attachment left in recovery by an interrupted removal and scans past a missing one', async () => {
  const a = await setup('a');
  const bytes = randomBytes(100);
  await a.write('Draft', [{ id: 'small', kind: 'data', filename: 'small.bin', mimeType: 'application/octet-stream', size: bytes.length }]);
  await a.writeAttachment('small', bytes);
  const staged = path.join(a.dataDir, 'session-drafts-recovery', 'draft-abc123');
  await fs.mkdir(staged, { recursive: true });
  await fs.rename(a.store.attachmentPath('draft', 'small'), path.join(staged, 'small'));
  const listing = await a.adapter.list();
  expect(listing.scopes).toEqual([{ id: projectScope, complete: true }]);
  expect(listing.items.map(({ key }) => key)).toContain(smallKey);
  expect(await fs.readFile(a.store.attachmentPath('draft', 'small'))).toEqual(bytes);
  await expect(fs.stat(staged)).rejects.toHaveProperty('code', 'ENOENT');
  await fs.rm(a.store.attachmentPath('draft', 'small'));
  const missing = await a.adapter.list();
  expect(missing.scopes).toEqual([{ id: projectScope, complete: false }]);
  expect(missing.items.map(({ key }) => key)).toEqual([draftKey]);
});

it('leaves 6 MB and path attachments on their owner and carries notes with the draft', async () => {
  const a = await setup('a');
  const b = await setup('b');
  const bytes = new Uint8Array(6_000_000);
  const small = randomBytes(10);
  await a.write('Keep both files here', [
    { id: 'large', kind: 'data', filename: 'large.bin', mimeType: 'application/octet-stream', size: bytes.length },
    { id: 'path', kind: 'path', filename: '/here/secret-file', path: '/here/secret-file', mimeType: 'text/plain', size: 2 },
    { id: 'small', kind: 'data', filename: 'small.bin', mimeType: 'application/octet-stream', size: small.length },
  ]);
  await a.writeAttachment('large', bytes);
  await a.writeAttachment('small', small);
  await a.sync();
  await b.sync();
  expect(await b.draft()).toMatchObject({
    attachments: [{ id: 'small', pending: true }],
    attachmentNotes: [
      { id: 'large', reason: 'too-large', size: bytes.length, filename: 'large.bin' },
      { id: 'path', reason: 'machine-bound', size: 2 },
    ],
  });
  expect(a.status()?.skipped).toContainEqual(expect.objectContaining({ key: largeKey, reason: 'too-large' }));
  expect(pair.server.rows('drafts')).toHaveLength(2);
  expect(Buffer.from((await a.adapter.read(draftKey)).item.body).toString()).not.toContain('/here/secret-file');
  expect(await fs.stat(a.store.attachmentPath('draft', 'large'))).toHaveProperty('size', bytes.length);
  await b.store.openDraft('draft');
  await b.write('Edited without those files');
  await b.sync();
  await a.sync();
  expect(await a.draft()).toMatchObject({ text: 'Edited without those files', attachments: [{ id: 'small' }, { id: 'large' }, { id: 'path' }] });
  await b.remove();
  await b.sync();
  await a.sync();
  expect(await a.draft()).toMatchObject({ attachments: [{ id: 'small' }, { id: 'large' }, { id: 'path' }] });
  expect(await fs.readFile(a.store.attachmentPath('draft', 'small'))).toEqual(small);
  expect(a.status()?.deferred).toContainEqual(expect.objectContaining({ key: draftKey, reason: 'draft has local-only attachments' }));
});

it('applies remote text without dropping local-only files and confirmed mentions', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.write('Original', [], ['/here/local-file', 'src/readme.md']);
  await a.sync();
  await b.sync();
  expect(await b.draft()).toMatchObject({ mentions: ['src/readme.md'] });
  await a.write('Original', [{ id: 'local', kind: 'path', filename: 'local.txt', path: '/here/local-file', mimeType: 'text/plain', size: 1 }]);
  b.setClock(200);
  await b.write('Text on B');
  await b.sync();
  await a.sync();
  expect(await a.draft()).toMatchObject({
    text: 'Text on B', mentions: ['src/readme.md', '/here/local-file'],
    attachments: [{ id: 'local', kind: 'path', path: '/here/local-file' }],
  });
  expect(await a.adapter.read(draftKey)).toEqual(await b.adapter.read(draftKey));
});

it('cleans up a portable attachment removed remotely without touching a local-only file', async () => {
  const a = await setup('a');
  const b = await setup('b');
  const pathFile = { id: 'local', kind: 'path' as const, filename: 'local.txt', path: '/here/local-file', mimeType: 'text/plain', size: 1 };
  await a.write('Two attachments', [
    { id: 'small', kind: 'data', filename: 'small.bin', mimeType: 'application/octet-stream', size: 3 }, pathFile,
  ]);
  await a.writeAttachment('small', new Uint8Array([0, 1, 2]));
  await a.sync();
  await b.sync();
  await b.store.openDraft('draft');

  await b.write('Remove the upload', []);
  const previous = await a.adapter.read(draftKey);
  const incoming = await b.adapter.read(draftKey);
  expect(await a.adapter.apply([{ type: 'put', key: draftKey, scope: projectScope, item: incoming.item, expectedRevision: previous.revision }]))
    .toEqual([{ key: draftKey, result: 'applied', revision: incoming.revision }]);
  expect(await a.draft()).toMatchObject({ text: 'Remove the upload', attachments: [pathFile] });
  expect(await fs.stat(a.store.attachmentPath('draft', 'small'))).toHaveProperty('size', 3);

  await b.sync();
  await a.sync();
  await a.sync();
  expect(await a.draft()).toMatchObject({ text: 'Remove the upload', attachments: [pathFile] });
  await expect(fs.stat(a.store.attachmentPath('draft', 'small'))).rejects.toHaveProperty('code', 'ENOENT');
});

it.each(['unchanged', 'edit during apply', 'edit after import', 'atomic replacement during cleanup'])('handles a pending upload removal: %s', async (scenario: string) => {
  let replacingFile: string | null = null;
  const replaceBeforeRemoval = async (file: string) => {
    if (replacingFile !== file) return;
    replacingFile = null;
    const replacement = `${file}.editor`;
    await fs.writeFile(replacement, new Uint8Array([3, 4, 5, 6]));
    await fs.rename(replacement, file);
  };
  const a = await setup('a', true, {
    ...fs,
    async rename(from, to) {
      await replaceBeforeRemoval(String(from));
      await fs.rename(from, to);
    },
    async unlink(file) {
      await replaceBeforeRemoval(String(file));
      await fs.unlink(file);
    },
  });
  const b = await setup('b');
  await a.write('Pending upload', [
    { id: 'small', kind: 'data', filename: 'small.bin', mimeType: 'application/octet-stream', size: 3 },
    { id: 'local', kind: 'path', filename: 'local.txt', path: '/here/local-file', mimeType: 'text/plain', size: 1 },
  ]);
  await a.writeAttachment('small', new Uint8Array([0, 1, 2]));
  await a.sync();
  await b.sync();
  expect(b.status()?.deferred).toContainEqual(expect.objectContaining({ key: smallKey, reason: 'lazy' }));

  await b.write('Remove the pending upload', []);
  await b.sync();
  const file = a.store.attachmentPath('draft', 'small');
  const edit = () => fs.writeFile(file, new Uint8Array([3, 4, 5, 6]));
  if (scenario === 'edit during apply') a.beforeApply(edit);
  await a.sync();
  if (scenario === 'edit after import') await edit();
  if (scenario === 'atomic replacement during cleanup') replacingFile = file;
  await a.sync();
  if (scenario !== 'unchanged') expect(await fs.stat(file)).toHaveProperty('size', 4);
  else await expect(fs.stat(file)).rejects.toHaveProperty('code', 'ENOENT');
  expect(pair.server.rows('drafts').filter(({ deleted }) => deleted)).toHaveLength(scenario === 'unchanged' ? 1 : 0);
  expect(await a.draft()).toMatchObject({ text: 'Remove the pending upload', attachments: [{ id: 'local' }] });
});

it('does not delete an account draft when another checkout becomes the only local project', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.write('Original');
  await a.sync();
  await b.sync();
  await a.replaceCheckout();
  expect((await a.adapter.list()).scopes).toEqual([]);
  await a.sync();
  await b.sync();
  expect(await b.draft()).toMatchObject({ text: 'Original' });
  expect(pair.server.rows('drafts').every((row) => !row.deleted)).toBe(true);
});

it('reconciles an edit made between scan and apply using the default draft merge', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.write('Original');
  await a.sync();
  await b.sync();
  a.setClock(200);
  await a.write('Changed on A');
  await a.sync();
  b.setClock(300);
  b.beforeApply(() => b.write('Typed on B during pull'));
  await b.sync();
  expect(b.results).toContainEqual({ key: draftKey, result: 'changed' });
  await a.sync();
  expect(await a.draft()).toMatchObject({ text: 'Typed on B during pull' });
  expect(await b.draft()).toMatchObject({ text: 'Typed on B during pull' });
  await a.remove();
  await a.sync();
  await b.sync();
  expect(await b.draft()).toBeUndefined();
});

it('defers a missing project and stops the round on a malformed store', async () => {
  const a = await setup('a');
  const b = await setup('b', false);
  await a.write('A draft for this project');
  await a.sync();
  await b.sync();
  expect(await b.draft()).toBeUndefined();
  expect(b.status()?.deferred).toContainEqual(expect.objectContaining({ key: draftKey, reason: 'project unavailable' }));
  await b.addProject();
  await b.sync();
  await fs.writeFile(path.join(a.dataDir, 'session-drafts.json'), '{');
  await a.sync();
  expect(a.status()?.state).toBe('error');
  expect(pair.server.rows('drafts').every((row) => !row.deleted)).toBe(true);
  expect(await b.draft()).toMatchObject({ text: 'A draft for this project' });
});

it('keeps enterprise-blocked draft data on the machine', async () => {
  const a = await setup('a');
  a.blockSync();
  await a.write('Private');
  await a.sync();
  expect(a.status()?.state).toBe('blocked-by-policy');
  expect(pair.server.requests).toEqual([]);
  expect(await a.draft()).toMatchObject({ text: 'Private' });
});
