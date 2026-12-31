import type * as fs from 'node:fs/promises';
import path from 'node:path';
import { isMissingFileError } from './file-errors.js';

type Paths = Pick<typeof fs, 'lstat' | 'readlink' | 'realpath'>;
type Writer = Paths & Pick<typeof fs, 'mkdir' | 'writeFile' | 'chmod' | 'rename' | 'rm'>;
const separator = process.platform === 'win32' ? /[\\/]/ : '/';

async function existing<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (!isMissingFileError(error)) throw error;
    return null;
  }
}

export async function resolveWriteTarget(io: Paths, file: string, visit?: (part: string) => void) {
  if (!visit) {
    const resolved = await existing(() => io.realpath(file));
    if (resolved !== null) return resolved;
  }
  const absolute = path.resolve(file);
  let base = path.parse(absolute).root;
  const queue = absolute.slice(base.length).split(separator);
  let links = 0;
  while (queue.length) {
    const name = queue.shift();
    if (!name || name === '.') continue;
    if (name === '..') {
      base = path.dirname(base);
      continue;
    }
    const part = path.join(base, name);
    visit?.(part);
    const stat = await io.lstat(part).catch(error => {
      if (!isMissingFileError(error) || queue.includes('..') || queue.includes('.')) throw error;
      return null;
    });
    if (!stat) return path.join(part, ...queue);
    if (stat.isSymbolicLink()) {
      if (++links > 40) throw Object.assign(new Error(`Too many symbolic links: ${file}`), { code: 'ELOOP' });
      const target = await io.readlink(part);
      const { root } = path.parse(target);
      if (root && !path.isAbsolute(target)) throw new Error(`Cannot resolve drive-relative link: ${part}`);
      if (root) base = path.resolve(base, root);
      const components = target.slice(root.length).split(separator);
      if (components.at(-1) === '') components.push('.');
      queue.unshift(...components);
    } else {
      if (queue.length && !stat.isDirectory()) throw Object.assign(new Error(`Not a directory: ${part}`), { code: 'ENOTDIR' });
      base = await io.realpath(part);
    }
  }
  return base;
}

const active = new Set<string>();

export async function withJsonTargets<T>(io: Paths, files: string[], mutate: () => Promise<T>) {
  const paths = await Promise.all(files.map(file => resolveWriteTarget(io, file)));
  const keys = paths.map(file => file.toUpperCase().normalize());
  if (keys.some(key => active.has(key))) {
    throw Object.assign(new Error('Another save is using the same app-data file; reload and retry'), { status: 409 });
  }
  keys.forEach(key => active.add(key));
  try {
    return await mutate();
  } finally {
    keys.forEach(key => active.delete(key));
  }
}

export async function writeJsonAtomic(io: Writer, file: string, json: string, links: 'follow' | 'replace' | 'pinned' = 'follow',
  newMode?: number, beforeCommit?: () => Promise<void>) {
  const target = links === 'follow' ? await resolveWriteTarget(io, file) : file;
  const stat = links === 'replace' ? null : await existing(() => io.lstat(target));
  if (stat && !stat.isFile()) throw new Error(`Expected a regular JSON file: ${target}`);
  const mode = stat ? stat.mode & 0o7777 : newMode;
  const temp = `${target}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await io.mkdir(path.dirname(target), { recursive: true });
  let created = false;
  try {
    await io.writeFile(temp, json, { flag: 'wx', encoding: 'utf8', mode });
    created = true;
    if (mode !== undefined) await io.chmod(temp, mode);
    await beforeCommit?.();
    await io.rename(temp, target);
  } catch (error) {
    if (created || !error || typeof error !== 'object' || !('code' in error) || error.code !== 'EEXIST') {
      await io.rm(temp, { force: true }).catch(() => undefined);
    }
    throw error;
  }
}
