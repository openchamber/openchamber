import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

export const MAX_DOWNLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
const PART_FILE_PREFIX = '.openchamber-dl-';
const PART_FILE_SUFFIX = '.part';

const HANDLED_COMMANDS = new Set([
  'desktop_file_download_open',
  'desktop_file_download_write',
  'desktop_file_download_finish',
  'desktop_file_download_abort',
  'desktop_save_markdown_file',
]);

const optionalStringSchema = z.string().catch('');
const ownerIdSchema = z.number().int();
const nonEmptyIdSchema = z.string().min(1);
const errorCodeSchema = z.object({ code: z.string().optional() });
const markdownArgsSchema = z.object({
  defaultFileName: z.string().trim().min(1),
  content: z.string().catch(''),
});

export const sanitizeDownloadFilename = (rawName) => {
  const normalized = optionalStringSchema.parse(rawName).replace(/\\/g, '/').trim();
  const base = path.posix.basename(normalized).replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!base || base === '.' || base === '..') {
    return 'file';
  }
  return base;
};

const classifyDownloadDiskError = (error) => {
  const parsed = errorCodeSchema.safeParse(error);
  const code = parsed.success ? parsed.data.code ?? '' : '';
  if (code === 'ENOSPC' || code === 'EDQUOT') {
    return { code: 'no-space', message: 'Not enough disk space' };
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return { code: 'permission', message: 'Permission denied for the chosen folder' };
  }
  const message = error instanceof Error && error.message ? error.message : 'Failed to write file';
  return { code: 'unknown', message };
};

const toChunkView = (chunk) => {
  if (chunk instanceof Uint8Array) return chunk;
  if (ArrayBuffer.isView(chunk)) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return null;
};

const waitForStreamClose = (stream) => {
  if (!stream || stream.closed) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      stream.off('close', done);
      stream.off('error', done);
      resolve();
    };
    stream.once('close', done);
    stream.once('error', done);
  });
};

const writeChunkToStream = (entry, chunk) => new Promise((resolve, reject) => {
  if (entry.streamError) {
    reject(entry.streamError);
    return;
  }
  const stream = entry.stream;
  let settled = false;
  const cleanup = () => {
    stream.off('drain', onDrain);
    stream.off('error', onError);
    stream.off('close', onClose);
  };
  const onDrain = () => {
    if (settled) return;
    settled = true;
    cleanup();
    resolve();
  };
  const onError = (error) => {
    if (settled) return;
    settled = true;
    cleanup();
    reject(error);
  };
  const onClose = () => {
    if (settled) return;
    settled = true;
    cleanup();
    reject(entry.streamError || new Error('Download stream closed unexpectedly'));
  };

  stream.once('error', onError);
  stream.once('close', onClose);
  const ok = stream.write(chunk);
  if (ok) {
    if (!settled) {
      settled = true;
      cleanup();
      resolve();
    }
    return;
  }
  stream.once('drain', onDrain);
});

const endStreamAndWait = (entry) => new Promise((resolve, reject) => {
  if (entry.streamError) {
    reject(entry.streamError);
    return;
  }
  const stream = entry.stream;
  let settled = false;
  let finished = Boolean(stream.writableFinished);
  const cleanup = () => {
    stream.off('finish', onFinish);
    stream.off('close', onClose);
    stream.off('error', onError);
  };
  const onFinish = () => {
    finished = true;
    if (stream.closed && !settled) {
      settled = true;
      cleanup();
      resolve();
    }
  };
  const onClose = () => {
    if (settled) return;
    settled = true;
    cleanup();
    if (entry.streamError) {
      reject(entry.streamError);
    } else if (!finished) {
      reject(new Error('Download stream closed before finishing'));
    } else {
      resolve();
    }
  };
  const onError = (error) => {
    if (settled) return;
    settled = true;
    cleanup();
    reject(error);
  };

  stream.once('finish', onFinish);
  stream.once('close', onClose);
  stream.once('error', onError);
  stream.end();
});

export const createFileDownloadSink = ({
  showSaveDialog,
  getDefaultDir = () => os.homedir(),
  openExclusive = (tempPath) => fsp.open(tempPath, 'wx'),
  writeTextFile = (targetPath, content) => fsp.writeFile(targetPath, content, 'utf8'),
  rm = fsp.rm,
  replaceFile = fsp.rename,
  randomId = () => crypto.randomBytes(16).toString('hex'),
}) => {
  const active = new Map();
  const ownerGenerations = new Map();
  const watchedContents = new WeakSet();
  let globalGeneration = 0;
  let lastDirectory = '';

  const ownerGenerationOf = (ownerId) => ownerGenerations.get(ownerId) ?? 0;

  const discardEntry = (id, entry) => {
    if (entry.discardPromise) return entry.discardPromise;
    entry.closing = true;
    const promise = (async () => {
      try {
        if (entry.stream && !entry.stream.destroyed) {
          entry.stream.destroy();
        }
        await waitForStreamClose(entry.stream);
      } finally {
        try {
          await rm(entry.tempPath, { force: true });
        } catch {}
        if (active.get(id) === entry) {
          active.delete(id);
        }
      }
      return true;
    })();
    entry.discardPromise = promise;
    return promise;
  };

  const abortEntry = async (id, entry) => {
    if (entry.commitPromise) {
      await entry.commitPromise;
      return false;
    }
    entry.canceled = true;
    return discardEntry(id, entry);
  };

  const resolveOwnedEntry = (ownerId, id) => {
    const parsedOwner = ownerIdSchema.safeParse(ownerId);
    const parsedId = nonEmptyIdSchema.safeParse(id);
    if (!parsedOwner.success || !parsedId.success) return null;
    const entry = active.get(parsedId.data);
    if (!entry || entry.ownerId !== parsedOwner.data) return null;
    return entry;
  };

  const open = async ({ browserWindow, ownerId, suggestedName }) => {
    const parsedOwner = ownerIdSchema.safeParse(ownerId);
    if (!parsedOwner.success) {
      return { status: 'error', code: 'unknown', message: 'Invalid download owner' };
    }
    const validOwnerId = parsedOwner.data;
    const generationAtStart = ownerGenerationOf(validOwnerId);
    const globalGenerationAtStart = globalGeneration;
    const safeName = sanitizeDownloadFilename(suggestedName);
    const baseDir = lastDirectory || getDefaultDir() || os.homedir();
    const defaultPath = path.join(baseDir, safeName);

    let dialogResult;
    try {
      dialogResult = await showSaveDialog(browserWindow || undefined, { defaultPath });
    } catch (error) {
      return { status: 'error', ...classifyDownloadDiskError(error) };
    }
    if (dialogResult?.canceled || !dialogResult?.filePath) {
      return { status: 'canceled' };
    }
    const isInvalidated = () => (
      globalGeneration !== globalGenerationAtStart
      || ownerGenerationOf(validOwnerId) !== generationAtStart
      || Boolean(browserWindow?.isDestroyed?.())
    );
    if (isInvalidated()) {
      return { status: 'canceled' };
    }

    const savePath = path.resolve(dialogResult.filePath);
    const targetDir = path.dirname(savePath);
    lastDirectory = targetDir;

    const id = randomId();
    const tempPath = path.join(targetDir, `${PART_FILE_PREFIX}${id}${PART_FILE_SUFFIX}`);
    let handle = null;
    let stream = null;
    try {
      handle = await openExclusive(tempPath);
      if (isInvalidated()) {
        await handle.close().catch(() => {});
        await rm(tempPath, { force: true }).catch(() => {});
        return { status: 'canceled' };
      }
      stream = handle.createWriteStream({ autoClose: true });
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await rm(tempPath, { force: true }).catch(() => {});
      return { status: 'error', ...classifyDownloadDiskError(error) };
    }

    const entry = {
      ownerId: validOwnerId,
      savePath,
      tempPath,
      stream,
      bytesWritten: 0,
      closing: false,
      canceled: false,
      streamError: null,
      discardPromise: null,
      commitPromise: null,
    };
    stream.on('error', (error) => {
      entry.streamError = error;
    });
    active.set(id, entry);
    return { status: 'opened', id, savePath };
  };

  const write = async ({ ownerId, id, chunk }) => {
    const entry = resolveOwnedEntry(ownerId, id);
    if (!entry || entry.closing) {
      return { status: 'error', code: 'unknown', message: 'Download handle is not active' };
    }
    const view = toChunkView(chunk);
    if (!view) {
      await discardEntry(id, entry);
      return { status: 'error', code: 'unknown', message: 'Invalid download chunk' };
    }
    if (view.byteLength > MAX_DOWNLOAD_CHUNK_BYTES) {
      await discardEntry(id, entry);
      return { status: 'error', code: 'unknown', message: 'Download chunk exceeds maximum size' };
    }
    if (view.byteLength === 0) {
      return { status: 'ok', bytesWritten: entry.bytesWritten };
    }
    try {
      await writeChunkToStream(entry, view);
      entry.bytesWritten += view.byteLength;
      return { status: 'ok', bytesWritten: entry.bytesWritten };
    } catch (error) {
      await discardEntry(id, entry);
      return { status: 'error', ...classifyDownloadDiskError(error) };
    }
  };

  const finish = async ({ ownerId, id }) => {
    const entry = resolveOwnedEntry(ownerId, id);
    if (!entry || entry.closing) {
      return { status: 'error', code: 'unknown', message: 'Download handle is not active' };
    }
    entry.closing = true;
    try {
      await endStreamAndWait(entry);
    } catch (error) {
      await discardEntry(id, entry);
      if (entry.canceled) return { status: 'canceled' };
      return { status: 'error', ...classifyDownloadDiskError(error) };
    }
    if (entry.canceled) {
      await discardEntry(id, entry);
      return { status: 'canceled' };
    }
    entry.commitPromise = (async () => {
      try {
        await replaceFile(entry.tempPath, entry.savePath);
        if (active.get(id) === entry) {
          active.delete(id);
        }
        return { status: 'ok', savePath: entry.savePath, bytesWritten: entry.bytesWritten };
      } catch (error) {
        await discardEntry(id, entry);
        return { status: 'error', ...classifyDownloadDiskError(error) };
      }
    })();
    return entry.commitPromise;
  };

  const abort = async ({ ownerId, id }) => {
    const entry = resolveOwnedEntry(ownerId, id);
    if (!entry) return false;
    return abortEntry(id, entry);
  };

  const saveMarkdownFile = async (browserWindow, args) => {
    const parsed = markdownArgsSchema.safeParse(args);
    if (!parsed.success) {
      throw new Error('Default file name is required');
    }
    const result = await showSaveDialog(browserWindow || undefined, {
      defaultPath: parsed.data.defaultFileName,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (result?.canceled || !result?.filePath) {
      return null;
    }
    await writeTextFile(result.filePath, parsed.data.content);
    return result.filePath;
  };

  const abortAllForOwner = async (ownerId) => {
    const parsedOwner = ownerIdSchema.safeParse(ownerId);
    if (!parsedOwner.success) return;
    const validOwnerId = parsedOwner.data;
    ownerGenerations.set(validOwnerId, ownerGenerationOf(validOwnerId) + 1);
    const matching = [...active.entries()].filter(([, entry]) => entry.ownerId === validOwnerId);
    await Promise.allSettled(matching.map(([id, entry]) => abortEntry(id, entry)));
  };

  const abortAll = async () => {
    globalGeneration += 1;
    for (const ownerId of ownerGenerations.keys()) {
      ownerGenerations.set(ownerId, ownerGenerationOf(ownerId) + 1);
    }
    const entries = [...active.entries()];
    await Promise.allSettled(entries.map(([id, entry]) => abortEntry(id, entry)));
  };

  const handles = (command) => HANDLED_COMMANDS.has(command);

  const watchWindow = (contents) => {
    if (!contents || typeof contents.on !== 'function' || typeof contents.once !== 'function') return;
    if (watchedContents.has(contents)) return;
    watchedContents.add(contents);
    const ownerId = contents.id;
    contents.once('destroyed', () => {
      void abortAllForOwner(ownerId);
    });
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) {
        void abortAllForOwner(ownerId);
      }
    });
  };

  const invoke = (browserWindow, command, args = {}, senderWebContents = null) => {
    if (command === 'desktop_save_markdown_file') {
      return saveMarkdownFile(browserWindow, args);
    }
    const ownerContents = senderWebContents ?? browserWindow?.webContents ?? null;
    const ownerId = ownerContents?.id;
    switch (command) {
      case 'desktop_file_download_open':
        watchWindow(ownerContents);
        return open({ browserWindow, ownerId, suggestedName: args?.suggestedName });
      case 'desktop_file_download_write':
        return write({ ownerId, id: args?.id, chunk: args?.chunk });
      case 'desktop_file_download_finish':
        return finish({ ownerId, id: args?.id });
      case 'desktop_file_download_abort':
        return abort({ ownerId, id: args?.id });
      default:
        return null;
    }
  };

  return {
    handles,
    invoke,
    watchWindow,
    open,
    write,
    finish,
    abort,
    abortAllForOwner,
    abortAll,
    activeCount: () => active.size,
  };
};
