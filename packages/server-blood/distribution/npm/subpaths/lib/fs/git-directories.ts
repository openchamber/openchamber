import type { Dirent } from 'node:fs';
import type * as contract from '../../../contracts/lib/fs/git-directories.js';
import { binding } from '../../native.js';
import { field } from '../../fs-boundary.js';

type Folder = { dir: string; depth: number; repo: string | null };
const candidates = binding<(entries: Dirent[], depth: number, marker?: Dirent) => Dirent[]>('fs.candidates');

export const findGitDirectories: typeof contract.findGitDirectories = async ({
  rootPath, fsPromises: fs, path, readIgnoredFolders,
}) => {
  async function common(dir: string) {
    try {
      const real = await fs.realpath(dir);
      let git = path.join(real, '.git');
      if ((await fs.stat(git)).isFile()) {
        const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(await fs.readFile(git, 'utf8'))?.[1];
        if (!pointer) return null;
        git = path.resolve(real, pointer);
      }
      git = await fs.realpath(git);
      const shared = await fs.readFile(path.join(git, 'commondir'), 'utf8').catch(() => null);
      return await fs.realpath(shared === null ? git : path.resolve(git, shared.trim()));
    } catch { return null; }
  }
  const seen = new Set<string>();
  const repositories: string[] = [];
  const ignored = new Map<string, Promise<Set<string>>>();
  let base: Promise<string | null> | null = null;
  let remaining = 3000;
  let complete = true;
  const nested: Folder[] = [];
  for (const queue of [[{ dir: rootPath, depth: 0, repo: null }] as Folder[], nested]) {
    for (const { dir, depth, repo } of queue) {
      if (!remaining) { complete = false; break; }
      let entries;
      try {
        const real = await fs.realpath(dir);
        if (seen.has(real)) continue;
        seen.add(real);
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch (error) {
        if (dir === rootPath) throw error;
        complete = false;
        continue;
      }
      remaining--;
      const marker = entries.find(item => item.name === '.git');
      const checkout = marker && dir !== rootPath;
      if (marker && dir === rootPath) base = common(dir);
      else if (marker && !marker.isDirectory() && await base && await common(dir) === await base) continue;
      if (checkout) repositories.push(dir);
      const owner = marker ? dir : repo;
      const children = candidates(entries, depth, marker);
      if (owner && children.length && !ignored.has(owner)) ignored.set(owner, readIgnoredFolders(owner));
      const excluded = owner && children.length ? await ignored.get(owner) : undefined;
      const names: string[] = [];
      for (const child of children) {
        const file = path.join(dir, child.name);
        if (excluded?.has(path.relative(owner ?? dir, file).split(path.sep).join('/').normalize('NFC'))) continue;
        if (child.isSymbolicLink()) {
          try { if (!(await fs.stat(file)).isDirectory()) continue; }
          catch (error) {
            if (!['ENOENT', 'ENOTDIR', 'ELOOP'].some(code => code === field(error, 'code'))) complete = false;
            continue;
          }
        }
        names.push(child.name);
      }
      for (const name of names.sort()) (checkout ? nested : queue).push({ dir: path.join(dir, name), depth: depth + 1, repo: owner });
    }
  }
  return { repositories, complete };
};
