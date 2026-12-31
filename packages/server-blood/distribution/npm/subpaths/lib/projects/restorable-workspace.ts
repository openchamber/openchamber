import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { containsDirectory } from '../../project-contains.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { gitfileTarget } from '../git/gitfile.js';
import { normalizeGitOutputPath } from '../git/output-path.js';
import type * as API from '../../../contracts/lib/projects/restorable-workspace.js';
export type { RestoreTargetContext, RestoreTargetVerdict } from '../../../contracts/lib/projects/restorable-workspace.js';

const inspect = (name: string) => stat(name).catch((error: NodeJS.ErrnoException) =>
  error.code === 'ENOENT' || error.code === 'ENOTDIR' ? null : undefined);
async function comparable(name: string) {
  const path = await realpath(name).catch(() => resolve(name));
  return process.platform === 'win32' || process.platform === 'darwin' ? path.toLowerCase() : path;
}
async function linked(folder: string, marker: string): Promise<API.RestoreTargetVerdict> {
  const target = await readFile(marker, 'utf8').then(gitfileTarget, () => null);
  if (target === null) return 'unknown';
  const pointer = normalizeGitOutputPath(target);
  const path = isAbsolute(pointer) ? pointer : folder + sep + pointer;
  const info = await inspect(path);
  if (info === undefined) return 'unknown';
  if (info) return info.isDirectory() ? 'restorable' : 'stale';
  return await directoryReachability.check(path) === 'missing' ? 'stale' : 'unknown';
}
export const inspectRestoreTarget: typeof API.inspectRestoreTarget = async (value, context) => {
  const path = context.resolveDirectory(value);
  if (!path || context.refuseDirectory(path)) return 'unknown';
  const status = await directoryReachability.check(path);
  if (status !== 'available') return status === 'missing' ? 'stale' : 'unknown';
  const info = await inspect(path);
  if (info === undefined) return 'unknown';
  if (!info?.isDirectory()) return 'stale';
  let folder = path;
  for (;;) {
    const marker = join(folder, '.git');
    const entry = await inspect(marker);
    if (entry === undefined) return 'unknown';
    if (entry?.isDirectory()) return 'restorable';
    if (entry) return entry.isFile() ? linked(folder, marker) : 'unknown';
    const parent = dirname(folder);
    if (parent === folder) break;
    folder = parent;
  }
  const target = await comparable(path);
  const roots = await Promise.all(context.keptRoots.filter(Boolean).map(comparable));
  if (roots.some(root => containsDirectory(root, target))) return 'restorable';
  const entries = await readdir(path).catch(() => null);
  if (!entries) return 'unknown';
  return entries.length ? 'restorable' : 'stale';
};
