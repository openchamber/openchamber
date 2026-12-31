import { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { binding } from '../../native.js';
import { literalPathspec } from './directory-entry.js';
import type { RunGit, SubmoduleWork } from '../../../contracts/lib/git/worktree-submodule-work.js';
export type { RunGit, SubmoduleWork };

const paths = binding<(config: string) => string[]>('git.submodulePaths');
const exclude = binding<(shallow: string) => string>('git.shallowInput');
const directory = (path: string) => stat(path).then(entry => entry.isDirectory(), () => false);
const exists = (path: string) => lstat(path).then(() => true, () => false);
export function createSubmoduleWorkReader(run: RunGit) {
  async function git(cwd: string, args: string[], options?: Parameters<RunGit>[2]) {
    const result = await run(cwd, ['--no-optional-locks', ...args], options);
    if (!result.success) throw new Error(result.message || `git ${args[0]} failed`);
    return result.stdout;
  }
  const gitDir = async (cwd: string) => realpath((await git(cwd, ['rev-parse', '--absolute-git-dir'])).trim());
  async function pending(cwd: string, stored = false) {
    const prefix = stored ? ['--git-dir', '.', '--work-tree', '.'] : [];
    const shallow = (await git(cwd, [...prefix, 'rev-parse', '--git-path', 'shallow'])).trim();
    const input = exclude(await readFile(resolve(cwd, shallow), 'utf8').catch(() => ''));
    return (await git(cwd, [...prefix, 'rev-list', '-n1', '--all', '--not', '--remotes', '--stdin'], { input })).trim();
  }
  return async (root: string): Promise<SubmoduleWork> => {
    const work: SubmoduleWork = { present: false, uncommitted: [], unpushed: [] };
    const inspected = new Set<string>();
    async function checkouts(cwd: string, prefix: string) {
      const config = await run(cwd, ['config', '-z', '--file', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$']);
      if (!config.success && config.exitCode !== 1) throw new Error(config.message || 'git config failed');
      const links: string[] = [];
      for (const path of paths(config.stdout)) {
        const index = await git(cwd, ['ls-files', '--stage', '-z', '--', literalPathspec(path)]);
        if (index.startsWith('160000 ')) links.push(path);
      }
      for (const name of links) {
        const path = join(cwd, name);
        if (!await exists(join(path, '.git'))) continue;
        const label = prefix + name;
        work.present = true;
        inspected.add(await gitDir(path));
        if ((await git(path, ['status', '--porcelain', '--ignore-submodules=dirty'])).trim()) work.uncommitted.push(label);
        if (await pending(path)) work.unpushed.push(label);
        await checkouts(path, `${label}/`);
      }
    }
    async function stored(folder: string, prefix: string) {
      if (!await directory(folder)) return;
      for (const name of await readdir(folder)) {
        const path = join(folder, name);
        if (!await directory(path)) continue;
        const label = prefix + name;
        if (!await exists(join(path, 'HEAD'))) {
          await stored(path, `${label}/`);
          continue;
        }
        if (!inspected.has(await realpath(path)) && await pending(path, true)) work.unpushed.push(label);
        await stored(join(path, 'modules'), `${label}/`);
      }
    }
    await checkouts(root, '');
    const modules = join(await gitDir(root), 'modules');
    work.present ||= await directory(modules);
    await stored(modules, '');
    return work;
  };
}
