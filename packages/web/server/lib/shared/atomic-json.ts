import type fs from 'node:fs/promises';
import path from 'node:path';
import { isRecord } from './guards.js';

type TargetFs = Pick<typeof fs, 'realpath' | 'lstat' | 'readlink'>;
type AtomicJsonFs = TargetFs & Pick<typeof fs, 'chmod' | 'mkdir' | 'writeFile' | 'rename' | 'rm'>;

const MAX_LINK_HOPS = 40;
const activeTargets = new Set<string>();
const separator = process.platform === 'win32' ? /[\\/]/ : /\//;

const isMissing = (error: unknown): error is { code: 'ENOENT' } => isRecord(error) && error.code === 'ENOENT';

export const resolveWriteTarget = async (fs: TargetFs, filePath: string, visit?: (component: string) => void) => {
  if (!visit) {
    try {
      return await fs.realpath(filePath);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }

  const absolute = path.resolve(filePath);
  let directory = path.parse(absolute).root;
  let pending = absolute.slice(directory.length).split(separator);
  let hops = 0;
  while (pending.length > 0) {
    const [component, ...rest] = pending;
    pending = rest;
    if (!component || component === '.') continue;
    if (component === '..') {
      directory = path.dirname(directory);
      continue;
    }
    const candidate = path.join(directory, component);
    visit?.(candidate);
    let stat;
    try {
      stat = await fs.lstat(candidate);
    } catch (error) {
      if (!isMissing(error) || pending.some((part) => part === '..' || part === '.')) throw error;
      return path.join(candidate, ...pending);
    }
    if (!stat.isSymbolicLink()) {
      if (pending.length > 0 && !stat.isDirectory()) {
        throw Object.assign(new Error(`Not a directory: ${candidate}`), { code: 'ENOTDIR' });
      }
      directory = await fs.realpath(candidate);
      continue;
    }

    if (++hops > MAX_LINK_HOPS) {
      throw Object.assign(new Error(`Too many symbolic links: ${filePath}`), { code: 'ELOOP' });
    }
    const link = await fs.readlink(candidate);
    const { root } = path.parse(link);
    if (root) {
      if (!path.isAbsolute(link)) throw new Error(`Cannot resolve drive-relative link: ${candidate}`);
      directory = path.resolve(directory, root);
    }
    const components = link.slice(root.length).split(separator);
    if (components.at(-1) === '') components.push('.');
    pending = [...components, ...pending];
  }
  return directory;
};

export const withJsonTargets = async <T>(fs: TargetFs, files: string[], mutate: () => Promise<T>): Promise<T> => {
  const targets = new Set(await Promise.all(files.map(async (file) => (
    (await resolveWriteTarget(fs, file)).toUpperCase().normalize('NFC')
  ))));
  for (const target of targets) {
    if (activeTargets.has(target)) {
      throw Object.assign(new Error('Another save is using the same app-data file; reload and retry'), { status: 409 });
    }
  }
  for (const target of targets) activeTargets.add(target);
  try {
    return await mutate();
  } finally {
    for (const target of targets) activeTargets.delete(target);
  }
};

export const writeJsonAtomic = async (fs: AtomicJsonFs, filePath: string, json: string, links: 'follow' | 'replace' | 'pinned' = 'follow', newFileMode?: number, beforeCommit?: () => Promise<void>) => {
  const followLinks = links === 'follow';
  const target = followLinks ? await resolveWriteTarget(fs, filePath) : filePath;
  let stat = null;
  if (links !== 'replace') {
    try {
      stat = await fs.lstat(target);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  if (stat && !stat.isFile()) throw new Error(`Expected a regular JSON file: ${target}`);
  const mode = stat ? stat.mode & 0o7777 : newFileMode;
  const temporaryPath = `${target}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  let written = false;
  try {
    await fs.writeFile(temporaryPath, json, { encoding: 'utf8', mode, flag: 'wx' });
    written = true;
    if (mode !== undefined) await fs.chmod(temporaryPath, mode);
    await beforeCommit?.();
    await fs.rename(temporaryPath, target);
  } catch (error) {
    if (written || !isRecord(error) || error.code !== 'EEXIST') {
      await fs.rm(temporaryPath, { force: true }).catch(() => {});
    }
    throw error;
  }
};
