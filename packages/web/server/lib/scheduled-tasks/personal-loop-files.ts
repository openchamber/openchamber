import { constants, existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { createProjectFileLocks } from '../projects/file-lock.js';

const isMissing = (error: Error) => 'code' in error && error.code === 'ENOENT';
const validName = (name: string) => !name.startsWith('.') && name === name.normalize('NFC')
  && /^[^/\\:]+\.md$/u.test(name) && Array.from(name).every((char) => char.charCodeAt(0) >= 32);
const holdPathOf = (file: string) => path.join(path.dirname(file), '.account-sync', path.basename(file));
const locks = createProjectFileLocks({ fsPromises: fs, path });

export const personalLoopWasImported = (file: string) => existsSync(holdPathOf(file));
export const personalLoopNeedsApproval = (file: string) => {
  const marker = holdPathOf(file);
  try {
    const state = lstatSync(marker, { throwIfNoEntry: false });
    return Boolean(state && (!state.isFile() || readFileSync(marker, 'utf8') !== 'approved'));
  } catch {
    return true;
  }
};
const writeMarker = (marker: string, value: 'approved' | 'hold') => {
  const temporary = `${marker}.tmp-${crypto.randomUUID()}`;
  try {
    writeFileSync(temporary, value, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, marker);
  } finally {
    rmSync(temporary, { force: true });
  }
};
export const approvePersonalLoop = (file: string) => {
  if (personalLoopWasImported(file)) writeMarker(holdPathOf(file), 'approved');
};
export const withLoopFileWriteLock = <T>(file: string, write: () => Promise<T>) => locks.withFileWriteLock(file, file, write);

export const createPersonalLoopFiles = (homeDir: string, maxBytes: number) => {
  const agents = path.join(homeDir, '.agents');
  const root = path.join(agents, 'loops');
  const assertDirectory = async (dir: string) => {
    try {
      if (!(await fs.lstat(dir)).isDirectory()) throw new Error('Personal loop storage is not a directory');
      return true;
    } catch (error) {
      if (error instanceof Error && isMissing(error)) return false;
      throw error;
    }
  };
  const exists = async () => await assertDirectory(agents) && await assertDirectory(root);
  const read = async (name: string) => {
    if (!validName(name)) throw new Error('Invalid personal loop name');
    if (!await exists()) return null;
    try {
      const file = path.join(root, name);
      const noFollow = constants.O_NOFOLLOW ?? 0;
      const before = noFollow ? null : await fs.lstat(file, { bigint: true });
      if (before && !before.isFile()) throw new Error('Personal loop is not a regular file');
      const handle = await fs.open(file, constants.O_RDONLY | noFollow | (constants.O_NONBLOCK ?? 0));
      try {
        const stat = await handle.stat();
        if (!stat.isFile()) throw new Error('Personal loop is not a regular file');
        if (before) {
          const opened = await handle.stat({ bigint: true });
          if (before.ino !== opened.ino || before.dev !== opened.dev) throw new Error('Personal loop changed while opening');
        }
        const buffer = Buffer.alloc(Math.min(stat.size, maxBytes + 1));
        let length = 0;
        while (length < buffer.length) {
          const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
          if (bytesRead === 0) break;
          length += bytesRead;
        }
        return buffer.subarray(0, length);
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (error instanceof Error && isMissing(error)) return null;
      throw error;
    }
  };
  const list = async () => {
    if (!await exists()) return [];
    const files = await fs.readdir(root, { withFileTypes: true });
    const names = files.filter((entry) => validName(entry.name)).map((entry) => entry.name).sort();
    return Promise.all(names.map(async (name) => {
      const stat = await fs.lstat(path.join(root, name), { bigint: true });
      return { name, fingerprint: stat.isFile() ? `${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}` : null };
    }));
  };
  const importFile = async (name: string, value: Uint8Array | null, matches: (bytes: Uint8Array | null) => boolean) => {
    if (!validName(name)) return 'invalid';
    await exists();
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const file = path.join(root, name);
    return withLoopFileWriteLock(file, async () => {
      const current = await read(name);
      if (current && current.length > maxBytes) return 'unavailable';
      if (!matches(current)) return 'changed';
      if (!value) {
        await fs.rm(file, { force: true });
        await fs.rm(holdPathOf(file), { force: true });
        return 'applied';
      }
      const marker = holdPathOf(file);
      const temporary = path.join(root, `.tmp-${crypto.randomUUID()}`);
      if (!await assertDirectory(path.dirname(marker))) await fs.mkdir(path.dirname(marker), { mode: 0o700, recursive: true });
      try {
        await fs.writeFile(temporary, value, { mode: 0o600, flag: 'wx' });
        if (!matches(await read(name))) return 'changed';
        const existed = personalLoopWasImported(file);
        const neededApproval = personalLoopNeedsApproval(file);
        writeMarker(marker, 'hold');
        try {
          await fs.rename(temporary, file);
        } catch (error) {
          if (existed) writeMarker(marker, neededApproval ? 'hold' : 'approved');
          else await fs.rm(marker, { force: true });
          throw error;
        }
        return 'applied';
      } finally {
        await fs.rm(temporary, { force: true });
      }
    });
  };
  return { root, list, read, importFile };
};
