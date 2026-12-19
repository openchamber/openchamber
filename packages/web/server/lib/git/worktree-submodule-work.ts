import fsp from 'node:fs/promises';
import path from 'node:path';

import type { GitCommandOptions, GitCommandResult } from './service-contracts.js';

export type RunGit = (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;

export interface SubmoduleWork {
  present: boolean;
  uncommitted: string[];
  unpushed: string[];
}

const STORED_REPOSITORY_WITHOUT_ITS_CHECKOUT = ['--git-dir', '.', '--work-tree', '.'];

const isDirectory = (target: string) => fsp.stat(target).then((stats) => stats.isDirectory(), () => false);
const exists = (target: string) => fsp.lstat(target).then(() => true, () => false);

export const createSubmoduleWorkReader = (runGit: RunGit) => {
  const git = async (cwd: string, args: string[], options?: GitCommandOptions) => {
    const result = await runGit(cwd, ['--no-optional-locks', ...args], options);
    if (!result.success) throw new Error(result.message || `git ${args[0]} failed`);
    return result.stdout;
  };
  const gitDirectoryOf = async (checkout: string) => fsp.realpath((await git(checkout, ['rev-parse', '--absolute-git-dir'])).trim());
  const fetchedShallowCommits = async (repository: string, locate: string[]) => {
    const file = path.resolve(repository, (await git(repository, [...locate, 'rev-parse', '--git-path', 'shallow'])).trim());
    const commits = await fsp.readFile(file, 'utf8').catch(() => '');
    return commits.split('\n').filter((commit) => /^[0-9a-f]{40,64}$/.test(commit));
  };
  const holdsUnpushedCommits = async (repository: string, locate: string[] = []) => {
    const fetched = (await fetchedShallowCommits(repository, locate)).map((commit) => `^${commit}\n`).join('');
    return Boolean((await git(repository, [...locate, 'rev-list', '-n1', '--all', '--not', '--remotes', '--stdin'], { input: fetched })).trim());
  };
  const submodulePaths = async (checkout: string) => {
    const listed = await runGit(checkout, ['config', '-z', '--file', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$']);
    if (!listed.success && listed.exitCode !== 1) throw new Error(listed.message || 'git config failed');
    const paths = listed.stdout.split('\0').flatMap((record) => (record.includes('\n') ? [record.slice(record.indexOf('\n') + 1)] : []));
    const gitlinks: string[] = [];
    for (const candidate of paths) {
      if ((await git(checkout, ['ls-files', '--stage', '-z', '--', `:(literal)${candidate}`])).startsWith('160000 ')) gitlinks.push(candidate);
    }
    return gitlinks;
  };

  const readCheckouts = async (checkout: string, prefix: string, work: SubmoduleWork, inspected: Set<string>) => {
    for (const gitlink of await submodulePaths(checkout)) {
      const submodule = path.join(checkout, gitlink);
      if (!await exists(path.join(submodule, '.git'))) continue;
      const label = `${prefix}${gitlink}`;
      work.present = true;
      inspected.add(await gitDirectoryOf(submodule));
      if ((await git(submodule, ['status', '--porcelain', '--ignore-submodules=dirty'])).trim()) work.uncommitted.push(label);
      if (await holdsUnpushedCommits(submodule)) work.unpushed.push(label);
      await readCheckouts(submodule, `${label}/`, work, inspected);
    }
  };

  const readStoredRepositories = async (modules: string, prefix: string, work: SubmoduleWork, inspected: Set<string>) => {
    if (!await isDirectory(modules)) return;
    const visit = async (name: string) => {
      const directory = path.join(modules, name);
      if (!await isDirectory(directory)) return;
      if (!await exists(path.join(directory, 'HEAD'))) {
        for (const child of await fsp.readdir(directory)) await visit(`${name}/${child}`);
        return;
      }
      const label = `${prefix}${name}`;
      const uninspected = !inspected.has(await fsp.realpath(directory));
      if (uninspected && await holdsUnpushedCommits(directory, STORED_REPOSITORY_WITHOUT_ITS_CHECKOUT)) work.unpushed.push(label);
      await readStoredRepositories(path.join(directory, 'modules'), `${label}/`, work, inspected);
    };
    for (const name of await fsp.readdir(modules)) await visit(name);
  };

  return async (worktreeDirectory: string): Promise<SubmoduleWork> => {
    const work: SubmoduleWork = { present: false, uncommitted: [], unpushed: [] };
    const inspected = new Set<string>();
    await readCheckouts(worktreeDirectory, '', work, inspected);
    const modules = path.join(await gitDirectoryOf(worktreeDirectory), 'modules');
    work.present ||= await isDirectory(modules);
    await readStoredRepositories(modules, '', work, inspected);
    return work;
  };
};
