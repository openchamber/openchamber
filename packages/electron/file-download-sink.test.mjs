import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  MAX_DOWNLOAD_CHUNK_BYTES,
  createFileDownloadSink,
  sanitizeDownloadFilename,
} from './file-download-sink.mjs';

const makeTempDir = async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'openchamber-dl-sink-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
};

test('sanitizeDownloadFilename strips directories and control characters and falls back safely', () => {
  assert.equal(sanitizeDownloadFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeDownloadFilename('C:\\Users\\me\\archive.tar.gz'), 'archive.tar.gz');
  assert.equal(sanitizeDownloadFilename('bad\x00name\n.bin'), 'badname.bin');
  assert.equal(sanitizeDownloadFilename('..'), 'file');
  assert.equal(sanitizeDownloadFilename(''), 'file');
});

test('returns canceled without creating any temp file when the save dialog is canceled', async (t) => {
  const dir = await makeTempDir(t);
  let requestedDefaultPath = '';
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async (_win, options) => {
      requestedDefaultPath = options.defaultPath;
      return { canceled: true, filePath: '' };
    },
  });

  const result = await sink.open({ browserWindow: null, ownerId: 1, suggestedName: 'report.bin' });
  assert.deepEqual(result, { status: 'canceled' });
  assert.equal(requestedDefaultPath, path.join(dir, 'report.bin'));
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), []);
});

test('streams chunks into a sibling .part file and commits atomically on finish', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'dataset.bin');
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
    randomId: () => '0123456789abcdef0123456789abcdef',
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 7, suggestedName: 'dataset.bin' });
  assert.equal(opened.status, 'opened');
  assert.equal(opened.savePath, destination);

  assert.equal(fs.existsSync(destination), false);
  assert.deepEqual(await fsp.readdir(dir), ['.openchamber-dl-0123456789abcdef0123456789abcdef.part']);

  const first = await sink.write({ ownerId: 7, id: opened.id, chunk: new Uint8Array([1, 2, 3]) });
  const second = await sink.write({ ownerId: 7, id: opened.id, chunk: new Uint8Array([4, 5]) });
  assert.deepEqual(first, { status: 'ok', bytesWritten: 3 });
  assert.deepEqual(second, { status: 'ok', bytesWritten: 5 });

  const finished = await sink.finish({ ownerId: 7, id: opened.id });
  assert.deepEqual(finished, { status: 'ok', savePath: destination, bytesWritten: 5 });
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), ['dataset.bin']);
  assert.deepEqual(await fsp.readFile(destination), Buffer.from([1, 2, 3, 4, 5]));
});

test('abort deletes the .part file without altering an existing destination file', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'existing.bin');
  await fsp.writeFile(destination, Buffer.from('original-bytes'));

  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 2, suggestedName: 'existing.bin' });
  assert.equal(opened.status, 'opened');
  await sink.write({ ownerId: 2, id: opened.id, chunk: Buffer.from('partial-new') });

  assert.equal(await sink.abort({ ownerId: 2, id: opened.id }), true);
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), ['existing.bin']);
  assert.equal(await fsp.readFile(destination, 'utf8'), 'original-bytes');
});

test('waits for drain backpressure before resolving a write', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'slow-disk.bin');
  let fakeStream = null;
  const writeInvoked = Promise.withResolvers();
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
    openExclusive: async () => ({
      createWriteStream: () => {
        const emitter = new EventEmitter();
        fakeStream = Object.assign(emitter, {
          closed: false,
          destroyed: false,
          writableFinished: false,
          write: () => {
            writeInvoked.resolve();
            return false;
          },
          end() {
            this.writableFinished = true;
            this.closed = true;
            this.emit('finish');
            this.emit('close');
          },
          destroy() {
            this.destroyed = true;
            this.closed = true;
            this.emit('close');
          },
        });
        return fakeStream;
      },
      close: async () => {},
    }),
    replaceFile: async () => {},
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 5, suggestedName: 'slow-disk.bin' });
  assert.equal(opened.status, 'opened');

  let resolved = false;
  const writePromise = sink.write({ ownerId: 5, id: opened.id, chunk: new Uint8Array([9, 8]) }).then((res) => {
    resolved = true;
    return res;
  });

  await writeInvoked.promise;
  await Promise.resolve();
  assert.equal(resolved, false);

  fakeStream.emit('drain');
  assert.deepEqual(await writePromise, { status: 'ok', bytesWritten: 2 });
  assert.equal(resolved, true);
  await sink.abort({ ownerId: 5, id: opened.id });
});

test('classifies ENOSPC write failures and cleans up the .part file', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'full-disk.bin');
  const unlinked = [];
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
    openExclusive: async () => ({
      createWriteStream: () => {
        const emitter = new EventEmitter();
        return Object.assign(emitter, {
          closed: false,
          destroyed: false,
          write() {
            queueMicrotask(() => {
              const err = Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
              this.emit('error', err);
            });
            return false;
          },
          destroy() {
            this.destroyed = true;
            this.closed = true;
            this.emit('close');
          },
        });
      },
      close: async () => {},
    }),
    rm: async (target) => { unlinked.push(target); },
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 3, suggestedName: 'full-disk.bin' });
  assert.equal(opened.status, 'opened');
  const writeResult = await sink.write({ ownerId: 3, id: opened.id, chunk: new Uint8Array(16) });
  assert.equal(writeResult.status, 'error');
  assert.equal(writeResult.code, 'no-space');
  assert.equal(sink.activeCount(), 0);
  assert.equal(unlinked.length, 1);
  assert.ok(unlinked[0].endsWith('.part'));
});

test('rejects writes, finishes, and aborts from a different webContents owner and oversized chunks', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'owned.bin');
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 10, suggestedName: 'owned.bin' });
  assert.equal(opened.status, 'opened');

  assert.equal((await sink.write({ ownerId: 99, id: opened.id, chunk: new Uint8Array([1]) })).status, 'error');
  assert.equal((await sink.finish({ ownerId: 99, id: opened.id })).status, 'error');
  assert.equal(await sink.abort({ ownerId: 99, id: opened.id }), false);
  assert.equal(sink.activeCount(), 1);

  const huge = await sink.write({ ownerId: 10, id: opened.id, chunk: new Uint8Array(MAX_DOWNLOAD_CHUNK_BYTES + 1) });
  assert.equal(huge.status, 'error');
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), []);
});

test('abortAllForOwner and abortAll clean up open .part files and cancel in-flight open dialogs', async (t) => {
  const dir = await makeTempDir(t);
  const firstDest = path.join(dir, 'a.bin');
  const secondDest = path.join(dir, 'b.bin');
  const thirdDialogOpened = Promise.withResolvers();
  const thirdDialogAnswer = Promise.withResolvers();
  let dialogCalls = 0;

  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => {
      dialogCalls += 1;
      if (dialogCalls === 1) return { canceled: false, filePath: firstDest };
      if (dialogCalls === 2) return { canceled: false, filePath: secondDest };
      thirdDialogOpened.resolve();
      return thirdDialogAnswer.promise;
    },
  });

  const a = await sink.open({ browserWindow: null, ownerId: 1, suggestedName: 'a.bin' });
  const b = await sink.open({ browserWindow: null, ownerId: 2, suggestedName: 'b.bin' });
  assert.equal(a.status, 'opened');
  assert.equal(b.status, 'opened');

  const pendingOpen = sink.open({ browserWindow: null, ownerId: 1, suggestedName: 'c.bin' });
  await thirdDialogOpened.promise;

  await sink.abortAllForOwner(1);
  assert.equal(sink.activeCount(), 1);

  thirdDialogAnswer.resolve({ canceled: false, filePath: path.join(dir, 'c.bin') });
  assert.deepEqual(await pendingOpen, { status: 'canceled' });
  assert.equal(sink.activeCount(), 1);

  await sink.abortAll();
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), []);
});

test('keeps .part filenames well below 255 bytes even for long target filenames and remembers last folder', async (t) => {
  const dir = await makeTempDir(t);
  const sub = path.join(dir, 'exports');
  await fsp.mkdir(sub);
  const longName = `${'a'.repeat(240)}.bin`;
  const destination = path.join(sub, longName);
  const defaultsSeen = [];

  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async (_win, options) => {
      defaultsSeen.push(options.defaultPath);
      return { canceled: false, filePath: defaultsSeen.length === 1 ? destination : '' };
    },
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 4, suggestedName: longName });
  assert.equal(opened.status, 'opened');
  const [partName] = await fsp.readdir(sub);
  assert.ok(partName.length < 100);
  await sink.finish({ ownerId: 4, id: opened.id });
  assert.equal(fs.existsSync(destination), true);

  await sink.open({ browserWindow: null, ownerId: 4, suggestedName: 'next.bin' });
  assert.equal(defaultsSeen[1], path.join(sub, 'next.bin'));
});

test('handles desktop_save_markdown_file through the shared save invoke boundary', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'notes.md');
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
  });

  assert.equal(sink.handles('desktop_save_markdown_file'), true);
  assert.equal(await sink.invoke(null, 'desktop_save_markdown_file', { defaultFileName: 'notes.md', content: '# Hi' }), destination);
  assert.equal(await fsp.readFile(destination, 'utf8'), '# Hi');
});

test('abortAll cancels a first-time open still awaiting showSaveDialog without creating a .part file', async (t) => {
  const dir = await makeTempDir(t);
  let resolveDialog;
  const dialogPromise = new Promise((resolve) => { resolveDialog = resolve; });
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: () => dialogPromise,
  });

  const pendingOpen = sink.open({ browserWindow: null, ownerId: 99, suggestedName: 'first.bin' });
  await sink.abortAll();
  resolveDialog({ canceled: false, filePath: path.join(dir, 'first.bin') });

  assert.deepEqual(await pendingOpen, { status: 'canceled' });
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), []);
});

test('invoke watches an unwatched sender webContents idempotently so navigation or destroy cleans up .part', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'early-window.bin');
  const listeners = new Map();
  const fakeContents = {
    id: 42,
    on(event, fn) {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
    },
    once(event, fn) {
      this.on(event, fn);
    },
  };
  let resolveCleanup;
  const cleanupDone = new Promise((resolve) => { resolveCleanup = resolve; });
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
    rm: async (targetPath, options) => {
      await fsp.rm(targetPath, options);
      resolveCleanup();
    },
  });

  const opened = await sink.invoke(null, 'desktop_file_download_open', { suggestedName: 'early-window.bin' }, fakeContents);
  assert.equal(opened.status, 'opened');
  // Calling watchWindow again on the same webContents must not duplicate listeners.
  sink.watchWindow(fakeContents);
  assert.equal((listeners.get('did-start-navigation') ?? []).length, 1);
  assert.equal((listeners.get('destroyed') ?? []).length, 1);

  await sink.invoke(null, 'desktop_file_download_write', { id: opened.id, chunk: Buffer.from('partial') }, fakeContents);
  for (const fn of listeners.get('did-start-navigation') ?? []) {
    fn({ isMainFrame: true, isSameDocument: false });
  }
  await cleanupDone;
  await Promise.resolve();
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), []);
});

const realHandleOpener = (gate, closed) => async (tempPath) => {
  await gate;
  const handle = await fsp.open(tempPath, 'wx');
  const close = handle.close.bind(handle);
  handle.close = async () => {
    closed.push(tempPath);
    return close();
  };
  return handle;
};

test('a cancel that lands while finish waits for the file to close keeps the original and removes the .part', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'existing.bin');
  await fsp.writeFile(destination, 'original-bytes');
  const endCalled = Promise.withResolvers();
  const releaseClose = Promise.withResolvers();
  let replaceCalls = 0;
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
    openExclusive: async (tempPath) => {
      await fsp.writeFile(tempPath, 'partial-new', { flag: 'wx' });
      return {
        createWriteStream: () => {
          const emitter = new EventEmitter();
          return Object.assign(emitter, {
            closed: false,
            destroyed: false,
            writableFinished: false,
            write: () => true,
            end() {
              this.writableFinished = true;
              this.emit('finish');
              endCalled.resolve();
              void releaseClose.promise.then(() => {
                this.closed = true;
                this.emit('close');
              });
            },
            destroy() {
              this.destroyed = true;
            },
          });
        },
        close: async () => {},
      };
    },
    replaceFile: async () => { replaceCalls += 1; },
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 11, suggestedName: 'existing.bin' });
  assert.equal(opened.status, 'opened');
  const finishing = sink.finish({ ownerId: 11, id: opened.id });
  await endCalled.promise;
  const aborting = sink.abort({ ownerId: 11, id: opened.id });
  releaseClose.resolve();

  assert.deepEqual(await finishing, { status: 'canceled' });
  assert.equal(await aborting, true);
  assert.equal(replaceCalls, 0);
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), ['existing.bin']);
  assert.equal(await fsp.readFile(destination, 'utf8'), 'original-bytes');
});

test('once the replace has started, abort and owner cleanup wait for it and the save completes', async (t) => {
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'existing.bin');
  await fsp.writeFile(destination, 'original-bytes');
  const replaceStarted = Promise.withResolvers();
  const releaseReplace = Promise.withResolvers();
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
    replaceFile: async (source, target) => {
      replaceStarted.resolve();
      await releaseReplace.promise;
      await fsp.rename(source, target);
    },
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 12, suggestedName: 'existing.bin' });
  await sink.write({ ownerId: 12, id: opened.id, chunk: Buffer.from('new-bytes') });
  const finishing = sink.finish({ ownerId: 12, id: opened.id });
  await replaceStarted.promise;

  let abortSettled = false;
  const aborting = sink.abort({ ownerId: 12, id: opened.id }).then((value) => {
    abortSettled = true;
    return value;
  });
  const ownerCleanup = sink.abortAllForOwner(12);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(abortSettled, false);

  releaseReplace.resolve();
  assert.deepEqual(await finishing, { status: 'ok', savePath: destination, bytesWritten: 9 });
  assert.equal(await aborting, false);
  await ownerCleanup;
  assert.equal(sink.activeCount(), 0);
  assert.deepEqual(await fsp.readdir(dir), ['existing.bin']);
  assert.equal(await fsp.readFile(destination, 'utf8'), 'new-bytes');
});

test('cancel and abortAll during a Windows replace retry wait for the retry instead of deleting the .part', async (t) => {
  const { replaceFileWithRetry } = await import('./windows-file-replace.mjs');
  const dir = await makeTempDir(t);
  const destination = path.join(dir, 'locked.bin');
  await fsp.writeFile(destination, 'original-bytes');
  const retryWaiting = Promise.withResolvers();
  const releaseRetry = Promise.withResolvers();
  let renameAttempts = 0;
  const sink = createFileDownloadSink({
    getDefaultDir: () => dir,
    showSaveDialog: async () => ({ canceled: false, filePath: destination }),
    replaceFile: (source, target) => replaceFileWithRetry(source, target, {
      platform: 'win32',
      rename: async (from, to) => {
        renameAttempts += 1;
        if (renameAttempts === 1) {
          throw Object.assign(new Error('resource busy'), { code: 'EBUSY' });
        }
        await fsp.rename(from, to);
      },
      wait: async () => {
        retryWaiting.resolve();
        await releaseRetry.promise;
      },
    }),
  });

  const opened = await sink.open({ browserWindow: null, ownerId: 13, suggestedName: 'locked.bin' });
  await sink.write({ ownerId: 13, id: opened.id, chunk: Buffer.from('new-bytes') });
  const finishing = sink.finish({ ownerId: 13, id: opened.id });
  await retryWaiting.promise;

  const aborting = sink.abort({ ownerId: 13, id: opened.id });
  const quitting = sink.abortAll();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fs.existsSync(path.join(dir, `.openchamber-dl-${opened.id}.part`)), true);

  releaseRetry.resolve();
  assert.equal((await finishing).status, 'ok');
  assert.equal(await aborting, false);
  await quitting;
  assert.equal(renameAttempts, 2);
  assert.deepEqual(await fsp.readdir(dir), ['locked.bin']);
  assert.equal(await fsp.readFile(destination, 'utf8'), 'new-bytes');
});

for (const [label, invalidate] of [
  ['owner cleanup', (sink, ownerId) => sink.abortAllForOwner(ownerId)],
  ['abortAll()', (sink) => sink.abortAll()],
]) {
  test(`${label} while the .part file is still opening closes it, deletes it and returns canceled`, async (t) => {
    const dir = await makeTempDir(t);
    const gate = Promise.withResolvers();
    const closed = [];
    const sink = createFileDownloadSink({
      getDefaultDir: () => dir,
      showSaveDialog: async () => ({ canceled: false, filePath: path.join(dir, 'late.bin') }),
      openExclusive: realHandleOpener(gate.promise, closed),
    });

    const pendingOpen = sink.open({ browserWindow: null, ownerId: 14, suggestedName: 'late.bin' });
    await new Promise((resolve) => setImmediate(resolve));
    await invalidate(sink, 14);
    gate.resolve();

    assert.deepEqual(await pendingOpen, { status: 'canceled' });
    assert.equal(closed.length, 1);
    assert.equal(sink.activeCount(), 0);
    assert.deepEqual(await fsp.readdir(dir), []);
  });
}
