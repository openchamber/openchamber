import type fs from 'node:fs/promises';
import type paths from 'node:path';
import { binding } from '../../native.js';
import { canonicalDirectoryPath } from './canonical-path.js';

type Real = Pick<typeof fs, 'realpath'>;
type Home = { homedir(): string };
type Target = { base: string; resolved: string };
type Deps = { fsPromises: Real; path: typeof paths; os: Home };
const within = binding<(relative: string, path: typeof paths) => boolean>('fs.within');
const chat = binding<(relative: string, separator: string) => boolean>('fs.chat');

export function isPathWithinRoot(file: string, base: string | null | undefined, path: typeof paths, os: Home) {
  return within(path.relative(path.resolve(base || os.homedir()), file), path);
}
export async function canonicalizeFinishedPath(file: string, files: Real, path: typeof paths) {
  const parent = await canonicalDirectoryPath(path.dirname(file), files, path);
  return path.join(parent, path.basename(file));
}
function root(base: string, { fsPromises, path }: Deps) {
  return canonicalDirectoryPath(base, fsPromises, path).catch(() => path.resolve(base));
}
async function contained({ base, resolved }: Target, deps: Deps, follow: boolean) {
  const { fsPromises, path, os } = deps;
  const directory = await root(base, deps);
  const leaf = () => canonicalizeFinishedPath(resolved, fsPromises, path);
  const file = follow ? await fsPromises.realpath(resolved).catch((error: unknown) => {
    if (error != null && Object(error).code === 'ENOENT') return leaf();
    throw error;
  }) : await leaf();
  return isPathWithinRoot(file, directory, path, os) ? file : null;
}
export const containedPath = (target: Target, deps: Deps) => contained(target, deps, false);
export const containedWritePath = (target: Target, deps: Deps) => contained(target, deps, true);
export async function containedPathOrChatFolder(target: Target, roots: string[], deps: Deps) {
  const file = await containedPath(target, deps);
  if (file !== null) return file;
  const { path, os } = deps;
  for (const base of roots) {
    if (isPathWithinRoot(target.resolved, base, path, os) && chat(path.relative(base, target.resolved), path.sep)) {
      return containedPath({ base, resolved: target.resolved }, deps);
    }
  }
  return null;
}
export async function containedMkdirPath(target: Target, roots: string[], deps: Deps) {
  return deps.path.resolve(target.resolved) === deps.path.resolve(target.base)
    ? root(target.base, deps) : containedPathOrChatFolder(target, roots, deps);
}
export async function containedRenamePaths(from: Target, to: Target, deps: Deps) {
  const [sourcePath, destinationPath] = await Promise.all([containedPath(from, deps), containedPath(to, deps)]);
  return sourcePath && destinationPath ? { sourcePath, destinationPath } : null;
}
