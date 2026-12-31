import { lstat, rm } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import type { SimpleGit } from 'simple-git';
import { binding } from './native.js';
import { diffOperations } from './git-diff.js';
import { createGitPathError, expandDirectoryEntries, literalPathspec, resolveDirectoryEntry } from './lib/git/directory-entry.js';
import { isInsideOrSameDirectory, toGitPath } from './lib/git/repository-paths.js';
import { readIndexEntries, restoreIndexEntries, unstageIndexEntries, type IndexEntrySnapshot } from './lib/git/index-snapshot.js';
import { requestedRevertScopeSchema, resolveRevertScope, unstageForRevert } from './lib/git/revert-scope.js';
import { readPorcelainStatus } from './lib/git/status-layout.js';

type API = typeof import('../contracts/lib/git/service.js');
type Context = { root: string; git: SimpleGit };
type Files = Awaited<ReturnType<typeof readPorcelainStatus>>['files'];
const selection = binding<(files: Files, paths: string[], stage: string[] | null) => { add: string[]; unstage: string[] }>('git.indexSelection');
const mode = binding<(output: string, path: string, count: false) => string | null>('git.indexMode');
const unique = (names: string[]) => [...new Set(names)];
const namesOf = <T>(paths: T[]) => paths.map(path => String(path || '')).filter(Boolean);
function validate(directory: string, paths: string[]) {
  const root = resolve(directory);
  for (const path of paths) {
    const target = resolve(root, path);
    if (target !== root && !target.startsWith(root + sep)) throw new Error(`Path is outside repository: ${path}`);
  }
}
export function fileResolver(run: API['runGitCommand']) {
  return async (cwd: string, file: string | undefined, root: string, directory = false) => {
    if (file === undefined) throw new TypeError('Git file path is required');
    let nested = false;
    let folder = false;
    for (const absolutePath of unique([resolve(root, file), resolve(cwd, file)])) {
      if (!isInsideOrSameDirectory(root, absolutePath)) continue;
      const repoPath = toGitPath(relative(root, absolutePath));
      const entry = await lstat(absolutePath).catch(() => null);
      const readMode = async (...args: string[]) => {
        const result = await run(root, [...args, '--', literalPathspec(repoPath)]);
        return result.success && mode(result.stdout, repoPath, false);
      };
      const index = await readMode('ls-files', '--stage', '-z');
      const head = await readMode('ls-tree', '-z', 'HEAD');
      const isSymbolicLink = !!entry?.isSymbolicLink();
      if (entry?.isFile() || isSymbolicLink || index || head) {
        return { absolutePath, repoPath, repoRoot: root, isSymbolicLink, isSubmodule: index === '160000' || head === '160000' };
      }
      if (!entry?.isDirectory()) continue;
      if (await lstat(join(absolutePath, '.git')).catch(() => null)) nested = true;
      else if (directory && repoPath && file.endsWith('/')) {
        const match = await resolveDirectoryEntry(run, root, repoPath, absolutePath);
        if (match) return match;
        nested = true;
      } else folder = true;
    }
    throw createGitPathError(nested ? 'nested_repository' : folder ? 'untracked_directory' : 'path_not_found', file);
  };
}
type Operations = Pick<API, 'stageFiles' | 'unstageFiles' | 'stashPush' | 'revertFile' | 'commit'>;
export function indexOperations(repository: (directory: string) => Promise<Context>, normalize: (directory: string) => string,
  run: API['runGitCommand'], buildGitEnv: API['buildGitEnv'], getGitBinary: API['getGitBinary']): Operations & ReturnType<typeof diffOperations> {
  const queues = new Map<string, Promise<void>>();
  const file = fileResolver(run);
  async function mutate<T>(directory: string, work: (context: Context, cwd: string) => Promise<T>) {
    const cwd = normalize(directory);
    const key = await repository(directory).then(ctx => ctx.root, () => cwd && resolve(cwd));
    const task = async () => work(await repository(directory), cwd);
    if (!key) return task();
    const active = (queues.get(key) ?? Promise.resolve()).then(task);
    const tail = active.then(() => undefined, () => undefined);
    queues.set(key, tail);
    try { return await active; }
    finally { if (queues.get(key) === tail) queues.delete(key); }
  }
  async function paths(cwd: string, root: string, names: string[], folders: boolean) {
    return unique(await Promise.all(names.map(async name => (await file(cwd, name, root, folders)).repoPath)));
  }
  async function change<T>(directory: string, input: T, stage: boolean) {
    const names = unique(namesOf(Array.isArray(input) ? input : [input]));
    if (!directory || !names.length) throw new Error(`directory and path are required for ${stage ? 'stage' : 'unstage'}File`);
    validate(normalize(directory), names);
    await mutate(directory, async ({ git, root }, cwd) => {
      const selected = await paths(cwd, root, names, stage);
      validate(root, selected);
      const specs = selected.map(literalPathspec);
      if (!stage) {
        try { await git.raw(['restore', '--staged', '--', ...specs]); }
        catch { await git.raw(['reset', 'HEAD', '--', ...specs]); }
        return;
      }
      async function add(args: string[]) {
        try { await git.raw(['add', '--', ...args]); }
        catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          if (!text.includes('pathspec') || !text.includes('did not match any files')) throw error;
          if (args === specs) for (const spec of args) await add([spec]);
        }
      }
      await add(specs);
    });
  }
  return {
    ...diffOperations(repository, normalize, file, mutate, { runGitCommand: run, buildGitEnv, getGitBinary }),
    stageFiles: (directory, input) => change(directory, input, true),
    unstageFiles: (directory, input) => change(directory, input, false),
    async stashPush(directory, options = {}) {
      const { git } = await repository(directory);
      const message = (typeof options.message === 'string' && options.message.trim()) || `OpenChamber stash ${new Date().toISOString()}`;
      const paths = Array.isArray(options.paths) ? options.paths : [];
      const args = ['stash', 'push', '--include-untracked', '-m', message];
      const output = await git.raw(paths.length ? ['--literal-pathspecs', ...args, '--', ...paths] : args);
      return { success: true, created: !/no local changes/i.test(output), message, output: output.trim() };
    },
    revertFile: (directory, name, options = {}) => mutate(directory, async ({ git, root }, cwd) => {
      const entry = await file(cwd, name, root);
      const spec = literalPathspec(entry.repoPath);
      const scope = await resolveRevertScope(git, spec, name, requestedRevertScopeSchema.parse(options?.scope));
      const tracked = await git.raw(['ls-files', '--error-unmatch', '--', spec]).then(() => true, () => false);
      if (!tracked) {
        try { await git.raw(['clean', '-f', '-d', '--', spec]); }
        catch { await rm(entry.absolutePath, { recursive: true, force: true }); }
        return;
      }
      if (scope === 'all') await unstageForRevert(git, spec);
      try { await git.raw(['restore', '--', spec]); }
      catch { await git.raw(['checkout', '--', spec]); }
    }),
    commit: (directory, message, options = {}) => mutate(directory, async ({ git, root }, cwd) => {
      const configured = async (scope: 'local' | 'global') => (await Promise.all(['user.name', 'user.email'].map(key =>
        git.getConfig(key, scope).then(result => result.value?.trim(), () => null)))).every(Boolean);
      if (!await configured('local') && !await configured('global')) {
        throw new Error('No Git author is configured. Choose an identity for this repository, or set user.name and user.email on this computer.');
      }
      const feed = async (args: string[], input: string) => {
        const result = await run(root, args, { input });
        if (!result.success) throw new Error(result.message || `git ${args[0]} failed`);
      };
      let saved: IndexEntrySnapshot | undefined;
      let specs: string[] | undefined;
      try {
        const requested = Array.isArray(options.files) ? namesOf(options.files) : [];
        if (options.addAll) await git.add('.');
        else if (requested.length) {
          const wanted = await paths(cwd, root, requested, true);
          const stage = Array.isArray(options.stageFiles) ? await paths(cwd, root, namesOf(options.stageFiles), false) : null;
          const { files } = await readPorcelainStatus(git);
          const selected = expandDirectoryEntries(wanted, files.map(row => row.path));
          if (!selected.length) throw new Error('No selected files are available to commit. Refresh git status and try again.');
          const { add, unstage } = selection(files, selected, stage);
          if (unstage.length) {
            saved = await readIndexEntries(git, unique(unstage));
            await unstageIndexEntries(git, feed, saved);
          }
          if (add.length) await git.raw(['add', '--', ...add.map(literalPathspec)]);
          if (!stage) specs = selected.map(literalPathspec);
        }
        const { commit, branch, summary } = await git.commit(message, specs);
        return { success: true, commit, branch, summary };
      } finally {
        if (saved) await restoreIndexEntries(feed, saved).catch(error => console.error('Failed to restore temporarily unstaged files:', error));
      }
    }),
  };
}
