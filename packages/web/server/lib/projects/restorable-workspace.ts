import fs from 'node:fs/promises';
import path from 'node:path';
import type { Stats } from 'node:fs';

import { directoryReachability } from '../directory-reachability/index.js';
import { gitfileTarget } from '../git/gitfile.js';
import { normalizeGitOutputPath } from '../git/output-path.js';

export type RestoreTargetVerdict = 'restorable' | 'stale' | 'unknown';

export interface RestoreTargetContext {
  resolveDirectory: (value: string) => string | null;
  refuseDirectory: (directory: string) => string | null;
  keptRoots: string[];
}

const GONE_CODES = new Set(['ENOENT', 'ENOTDIR']);
const CASE_INSENSITIVE_PLATFORMS = new Set(['win32', 'darwin']);

type Entry = { kind: 'found'; stats: Stats } | { kind: 'gone' } | { kind: 'failed' };

const statEntry = (target: string): Promise<Entry> => fs.stat(target).then(
  (stats): Entry => ({ kind: 'found', stats }),
  (error: NodeJS.ErrnoException): Entry => ({ kind: GONE_CODES.has(error.code ?? '') ? 'gone' : 'failed' }),
);

const comparable = async (directory: string) => {
  const real = await fs.realpath(directory).catch(() => path.resolve(directory));
  return CASE_INSENSITIVE_PLATFORMS.has(process.platform) ? real.toLowerCase() : real;
};

const isAtOrInside = (root: string, directory: string) => {
  const relative = path.relative(root, directory);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

const linkedGitDirectoryVerdict = async (folder: string, gitfile: string): Promise<RestoreTargetVerdict> => {
  const contents = await fs.readFile(gitfile, 'utf8').catch(() => null);
  const target = contents === null ? null : gitfileTarget(contents);
  if (target === null) return 'unknown';
  const pointer = normalizeGitOutputPath(target);
  const gitPath = path.isAbsolute(pointer) ? pointer : `${folder}${path.sep}${pointer}`;
  const gitDirectory = await statEntry(gitPath);
  if (gitDirectory.kind === 'found') return gitDirectory.stats.isDirectory() ? 'restorable' : 'stale';
  if (gitDirectory.kind === 'failed') return 'unknown';
  return await directoryReachability.check(gitPath) === 'missing' ? 'stale' : 'unknown';
};

const checkoutVerdict = async (directory: string): Promise<RestoreTargetVerdict | null> => {
  for (let folder = directory; ; folder = path.dirname(folder)) {
    const entry = path.join(folder, '.git');
    const found = await statEntry(entry);
    if (found.kind === 'failed') return 'unknown';
    if (found.kind === 'found') {
      if (found.stats.isDirectory()) return 'restorable';
      return found.stats.isFile() ? linkedGitDirectoryVerdict(folder, entry) : 'unknown';
    }
    if (path.dirname(folder) === folder) return null;
  }
};

export const inspectRestoreTarget = async (value: string, { resolveDirectory, refuseDirectory, keptRoots }: RestoreTargetContext): Promise<RestoreTargetVerdict> => {
  const directory = resolveDirectory(value);
  if (!directory || refuseDirectory(directory)) return 'unknown';
  const reachability = await directoryReachability.check(directory);
  if (reachability !== 'available') return reachability === 'missing' ? 'stale' : 'unknown';
  const target = await statEntry(directory);
  if (target.kind === 'failed') return 'unknown';
  if (target.kind === 'gone' || !target.stats.isDirectory()) return 'stale';

  const checkout = await checkoutVerdict(directory);
  if (checkout !== null) return checkout;

  const spelling = await comparable(directory);
  const roots = await Promise.all(keptRoots.filter((root) => root.length > 0).map(comparable));
  if (roots.some((root) => isAtOrInside(root, spelling))) return 'restorable';

  const entries = await fs.readdir(directory).catch(() => null);
  if (entries === null) return 'unknown';
  return entries.length === 0 ? 'stale' : 'restorable';
};
