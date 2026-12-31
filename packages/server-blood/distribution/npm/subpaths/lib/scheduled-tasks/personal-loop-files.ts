import { constants, existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { createProjectFileLocks } from '../projects/file-lock.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/personal-loop-files.js';

const valid = binding<(name: string) => boolean>('loops.valid');
const approval = binding<(state: ReturnType<typeof lstatSync>, read: typeof readFileSync, file: string) => boolean>('loops.marker');
const compare = binding<(bytes: Buffer | null, max: number, matches: (bytes: Uint8Array | null) => boolean) =>
  'changed' | 'unavailable' | null>('loops.compare');
const locks = createProjectFileLocks({ fsPromises: fs, path });
export const withLoopFileWriteLock: typeof API.withLoopFileWriteLock = (file, write) =>
  locks.withFileWriteLock(file, file, write);
const marker = (file: string) => path.join(path.dirname(file), '.account-sync', path.basename(file));
export const personalLoopWasImported = (file: string) => existsSync(marker(file));
export function personalLoopNeedsApproval(file: string) {
  const name = marker(file);
  try {
    return approval(lstatSync(name, { throwIfNoEntry: false }), readFileSync, name);
  } catch {
    return true;
  }
}

const privateFile = { flag: 'wx', mode: 0o600 };
function mark(file: string, hold: boolean) {
  const target = marker(file);
  const temp = `${target}.tmp-${randomUUID()}`;
  try {
    writeFileSync(temp, hold ? 'hold' : 'approved', privateFile);
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
}
export function approvePersonalLoop(file: string) {
  if (personalLoopWasImported(file)) mark(file, false);
}

function missing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
async function directory(dir: string) {
  const stat = await fs.lstat(dir).catch(error => {
    if (missing(error)) return null;
    throw error;
  });
  if (!stat) return false;
  if (!stat.isDirectory()) throw new Error('Personal loop storage is not a directory');
  return true;
}

async function readBounded(file: string, max: number) {
  const noFollow = constants.O_NOFOLLOW ?? 0;
  const original = noFollow ? undefined : await fs.lstat(file, { bigint: true });
  const regular = (stat: { isFile(): boolean }) => {
    if (!stat.isFile()) throw new Error('Personal loop is not a regular file');
  };
  if (original) regular(original);
  const handle = await fs.open(file, constants.O_RDONLY | noFollow | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat({ bigint: true });
    regular(stat);
    if (original && (stat.dev !== original.dev || stat.ino !== original.ino)) throw new Error('Personal loop changed while opening');
    const data = Buffer.alloc(Math.min(max + 1, Number(stat.size)));
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return data.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

export const createPersonalLoopFiles: typeof API.createPersonalLoopFiles = (home, max) => {
  const parent = path.join(home, '.agents');
  const root = path.join(parent, 'loops');
  const exists = async () => await directory(parent) && await directory(root);
  async function read(name: string) {
    if (!valid(name)) throw new Error('Invalid personal loop name');
    if (!await exists()) return null;
    return readBounded(path.join(root, name), max).catch(error => {
      if (missing(error)) return null;
      throw error;
    });
  }
  return {
    root, read,
    async list() {
      if (!await exists()) return [];
      const names = (await fs.readdir(root)).filter(valid).sort();
      return Promise.all(names.map(async name => {
        const stat = await fs.lstat(path.join(root, name), { bigint: true });
        const fingerprint = stat.isFile() ? `${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}` : null;
        return { name, fingerprint };
      }));
    },
    async importFile(name, value, matches) {
      if (!valid(name)) return 'invalid';
      await exists();
      await fs.mkdir(root, { mode: 0o700, recursive: true });
      const file = path.join(root, name);
      return withLoopFileWriteLock(file, async () => {
        const failure = compare(await read(name), max, matches);
        if (failure) return failure;
        if (!value) {
          await fs.rm(file, { force: true });
          await fs.rm(marker(file), { force: true });
          return 'applied' as const;
        }
        const dir = path.dirname(marker(file));
        if (!await directory(dir)) await fs.mkdir(dir, { mode: 0o700, recursive: true });
        const temp = path.join(root, `.tmp-${randomUUID()}`);
        try {
          await fs.writeFile(temp, value, privateFile);
          if (!matches(await read(name))) return 'changed' as const;
          const previous = personalLoopWasImported(file) ? personalLoopNeedsApproval(file) : null;
          mark(file, true);
          try {
            await fs.rename(temp, file);
          } catch (error) {
            if (previous === null) await fs.rm(marker(file), { force: true });
            else mark(file, previous);
            throw error;
          }
          return 'applied' as const;
        } finally {
          await fs.rm(temp, { force: true });
        }
      });
    },
  };
};
