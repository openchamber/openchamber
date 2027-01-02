import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import fsp from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type * as API from '../../../contracts/lib/node-self/project-files-disk.js';

export class ProjectFilePathError extends Error {}
type Identity = { dev: bigint; ino: bigint };
const matches = (left: Identity, right: Identity) => left.ino === right.ino && left.dev === right.dev;
const inspect = (path: string) => fsp.lstat(path, { bigint: true });
const missing = (error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return null;
  throw error;
};
const directory = constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);
const readable = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
function contains(root: string, child: string) {
  const suffix = relative(root, child);
  return suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix);
}
async function removeOwned(file: string, id: Identity) {
  const actual = await inspect(file).catch(() => null);
  if (actual?.isFile() && matches(actual, id)) await fsp.unlink(file).catch(() => undefined);
}
type Location = { file: string; check: (id?: Identity) => Promise<void> };
async function withParent<T>(root: string, path: string, excluded: readonly string[], create: boolean,
  run: (location: Location) => Promise<T>) {
  const proc = process.platform === 'linux' ? await fsp.statfs('/proc/self/fd').catch(() => null) : null;
  const handles: FileHandle[] = [];
  const parts = path.split('/');
  const leaf = parts.pop() ?? '';
  async function check(path: string, id: Identity) {
    const resolved = await fsp.realpath(path).catch(() => null);
    const current = resolved === path && !excluded.some(base => contains(base, path)) ? await inspect(path).catch(() => null) : null;
    if (!current || !matches(id, current)) throw new ProjectFilePathError('The file path changed or points to Git metadata');
  }
  let base = root;
  let canonical = root;
  let parent: Identity | undefined;
  try {
    for (const part of ['', ...parts]) {
      canonical = join(canonical, part);
      base = join(base, part);
      if (create && part) {
        await fsp.mkdir(base, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'EEXIST') throw error;
        });
      }
      const before = await inspect(base);
      if (!before.isDirectory()) throw new ProjectFilePathError('The file has a parent that is not a plain directory');
      if (process.platform !== 'win32') {
        const handle = await fsp.open(base, directory);
        handles.push(handle);
        if (!matches(before, await handle.stat({ bigint: true }))) throw new ProjectFilePathError('The directory changed');
        if (proc?.type === 0x9fa0) base = `/proc/self/fd/${handle.fd}`;
      }
      await check(canonical, before);
      parent = before;
    }
    const id = parent;
    if (!id) throw new ProjectFilePathError('The parent directory could not be verified');
    return await run({ file: join(base, leaf), check: fileId => fileId ? check(join(canonical, leaf), fileId) : check(canonical, id) });
  } finally { await Promise.all(handles.map(handle => handle.close())); }
}
export const readProjectFile: typeof API.readProjectFile = (root, path, limit, excluded) =>
  withParent(root, path, excluded, false, async ({ file, check }) => {
    const handle = await fsp.open(file, readable);
    try {
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || stat.nlink !== 1n || stat.size > limit) return null;
      await check(stat);
      const data = Buffer.alloc(limit + 1);
      let size = 0;
      while (size < data.length) {
        const { bytesRead } = await handle.read(data, size, data.length - size, size);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > limit) return null;
      const content = Buffer.alloc(size);
      data.copy(content, 0, 0, size);
      return { content, mode: Number(stat.mode) };
    } finally { await handle.close(); }
  }).catch(missing);

export const stageProjectFile: typeof API.stageProjectFile = (root, path, excluded, content, mode, replace) =>
  withParent<'written' | 'kept'>(root, path, excluded, true, async ({ file, check }) => {
    const prior = await fsp.lstat(file).catch(missing);
    if (prior && !prior.isFile()) throw new ProjectFilePathError('The destination is not a plain project file');
    if (prior && !replace) return 'kept';
    const temp = join(dirname(file), `.openchamber-${randomBytes(12).toString('hex')}.tmp`);
    const handle = await fsp.open(temp, 'wx', 0o600);
    let id: Identity | undefined;
    let published = false;
    try {
      id = await handle.stat({ bigint: true });
      await handle.writeFile(content);
      await handle.chmod(mode);
      await check();
      if (replace) await fsp.rename(temp, file);
      else {
        const linked = await fsp.link(temp, file).then(() => true, (error: NodeJS.ErrnoException) => {
          if (error.code !== 'EEXIST') throw error;
          return false;
        });
        if (!linked) { await check(); return 'kept'; }
      }
      published = true;
      await check();
      return 'written';
    } catch (error) {
      if (published && id) await removeOwned(file, id);
      throw error;
    } finally {
      await handle.close();
      if (id) await removeOwned(temp, id);
    }
  });
