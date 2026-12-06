import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';

type FileIdentity = { dev: bigint; ino: bigint };
const sameFile = (left: FileIdentity, right: FileIdentity) => left.dev === right.dev && left.ino === right.ino;
const missing = (error: NodeJS.ErrnoException) => error.code === 'ENOENT';
const directoryFlags = constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);
const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const PROC_SUPER_MAGIC = 0x9fa0;

const blocked = (directory: string, excluded: readonly string[]) => excluded.some((root) => {
  const relative = path.relative(root, directory);
  return !relative || relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
});

export class ProjectFilePathError extends Error {}

async function verify(candidate: string, identity: FileIdentity, excluded: readonly string[]) {
  const actual = await fs.realpath(candidate).catch(() => null);
  const current = actual === candidate && !blocked(actual, excluded) ? await fs.lstat(actual, { bigint: true }).catch(() => null) : null;
  if (!current || !sameFile(identity, current)) {
    throw new ProjectFilePathError('The file path changed or points to Git metadata');
  }
}

async function unlinkOwned(file: string, identity: FileIdentity) {
  const current = await fs.lstat(file, { bigint: true }).catch(() => null);
  if (current?.isFile() && sameFile(identity, current)) await fs.unlink(file).catch(() => undefined);
}

async function openParent<T>(root: string, relative: string, create: boolean, excluded: readonly string[], operation: (target: string, canonical: string, verifyParent: () => Promise<void>) => Promise<T>) {
  const directories: FileHandle[] = [];
  const proc = process.platform === 'linux' ? await fs.statfs('/proc/self/fd').catch(() => null) : null;
  const anchored = proc?.type === PROC_SUPER_MAGIC;
  const segments = relative.split('/');
  const leaf = segments.pop() ?? '';
  let canonical = root;
  let at = root;
  let identity: FileIdentity | null = null;
  try {
    for (const segment of ['', ...segments]) {
      canonical = path.join(canonical, segment);
      const candidate = path.join(at, segment);
      if (segment && create) {
        if (identity) await verify(path.dirname(canonical), identity, excluded);
        await fs.mkdir(candidate, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'EEXIST') throw error;
        });
      }
      const before = await fs.lstat(candidate, { bigint: true });
      if (!before.isDirectory()) throw new ProjectFilePathError('The file has a parent that is not a plain directory');
      if (process.platform !== 'win32') {
        const handle = await fs.open(candidate, directoryFlags);
        directories.push(handle);
        if (!sameFile(before, await handle.stat({ bigint: true }))) throw new ProjectFilePathError('The directory changed');
        at = anchored ? `/proc/self/fd/${handle.fd}` : candidate;
        if (anchored) {
          const anchor = await fs.stat(at, { bigint: true }).catch(() => null);
          if (!anchor?.isDirectory() || !sameFile(before, anchor)) throw new ProjectFilePathError('The directory handle is no longer accessible');
        }
      } else {
        at = candidate;
      }
      await verify(canonical, before, excluded);
      identity = before;
    }
    const parentIdentity = identity;
    if (!parentIdentity) throw new ProjectFilePathError('The parent directory could not be verified');
    return await operation(path.join(at, leaf), path.join(canonical, leaf), () => verify(canonical, parentIdentity, excluded));
  } finally {
    await Promise.all(directories.map((handle) => handle.close()));
  }
}

export function readProjectFile(root: string, relative: string, limit: number, excluded: readonly string[]) {
  return openParent(root, relative, false, excluded, async (target, canonical) => {
    const before = await fs.lstat(target, { bigint: true });
    if (!before.isFile() || before.size > limit) return null;
    const handle = await fs.open(target, readFlags);
    try {
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || !sameFile(before, stat) || stat.size > limit || stat.nlink !== 1n) return null;
      await verify(canonical, stat, excluded);
      const buffer = Buffer.alloc(limit + 1);
      let length = 0;
      while (length <= limit) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      await verify(canonical, stat, excluded);
      return length > limit || (await handle.stat({ bigint: true })).nlink !== 1n ? null : { content: Buffer.from(buffer.subarray(0, length)), mode: Number(stat.mode) };
    } finally {
      await handle.close();
    }
  }).catch((error: NodeJS.ErrnoException) => {
    if (missing(error)) return null;
    throw error;
  });
}

export function stageProjectFile(root: string, relative: string, excluded: readonly string[], content: Buffer, mode: number, replace: boolean, validate?: () => Promise<void>) {
  return openParent(root, relative, true, excluded, async (target, canonical, verifyParent) => {
    const existing = await fs.lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (missing(error)) return null;
      throw error;
    });
    if (existing && !existing.isFile() || blocked(canonical, excluded)) throw new ProjectFilePathError('The destination is not a plain project file');
    if (!replace && existing) return;
    const suffix = `.openchamber-${crypto.randomBytes(12).toString('hex')}.tmp`;
    const temporary = path.join(path.dirname(target), suffix);
    const realTemporary = path.join(path.dirname(canonical), suffix);
    await verifyParent();
    const handle = await fs.open(temporary, 'wx', 0o600);
    let identity: FileIdentity | null = null;
    let published = false;
    try {
      const stat = await handle.stat({ bigint: true });
      identity = stat;
      await verify(realTemporary, stat, excluded);
      await validate?.();
      await verify(realTemporary, stat, excluded);
      await handle.writeFile(content);
      await handle.chmod(mode);
      await validate?.();
      await verify(realTemporary, stat, excluded);
      await verifyParent();
      if (replace) await fs.rename(temporary, target);
      else await fs.link(temporary, target);
      published = true;
      await verifyParent();
      await verify(canonical, stat, excluded);
    } catch (error) {
      if (published && identity) await unlinkOwned(target, identity);
      throw error;
    } finally {
      await handle.close();
      if (identity) await unlinkOwned(temporary, identity);
    }
  });
}
