import { randomUUID } from 'node:crypto';
import { link, lstat, readFile, readlink, realpath, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { disposeWorktree, type bootstrapOperations } from './git-bootstrap.js';
import type { worktreeProject } from './git-project.js';
import { directoryReachability } from './lib/directory-reachability/index.js';
import { readCreateCommand, removeWithCreateCommandLock } from './lib/git/create-command-lock.js';
import { cleanBranchName } from './lib/git/existing-branch-refs.js';
import { normalizeGitOutputPath } from './lib/git/output-path.js';
import { isInsideOrSameDirectory } from './lib/git/repository-paths.js';
import { createGitWorktreeRemoval, isWorktreeBusyError, WORKTREE_BUSY_MESSAGE, WORKTREE_BUSY_RETRY_DELAYS_MS } from './lib/git/worktree-git-removal.js';
import type { createWorktreeRegistry } from './lib/git/worktree-registry.js';
import type { GitCommandResult } from './lib/git/service-contracts.js';

type API = typeof import('../contracts/lib/git/service.js');
type Dependencies = Pick<API, 'runGitCommand' | 'isBranchKeptOnWorktreeRemoval'> & {
  bootstrap: ReturnType<typeof bootstrapOperations>;
  project: ReturnType<typeof worktreeProject>;
  registry: ReturnType<typeof createWorktreeRegistry>;
  directoryPath(path: string): string;
  runChecked(directory: string, args: string[], fallback: string): Promise<GitCommandResult>;
  publish(directory: string): Promise<void>;
};
const present = (path: string) => stat(path).catch(() => null);
const inspect = (path: string) => lstat(path, { bigint: true }).catch(error => {
  if (error?.code !== 'ENOENT') throw error;
  return null;
});
const same = (left: { dev: bigint; ino: bigint }, right: { dev: bigint; ino: bigint } | null) =>
  left.dev === right?.dev && left.ino === right.ino;
async function gitLink(directory: string, common: () => Promise<string>, canonical: Dependencies['bootstrap']['canonical']) {
  const marker = join(directory, '.git');
  const original = await inspect(marker);
  if (!original?.isSymbolicLink() || !(await stat(marker)).isDirectory()) return null;
  const target = await readlink(marker, 'buffer');
  const metadata = await realpath(marker);
  const root = await common();
  if (await canonical(dirname(metadata)) !== await canonical(join(root, 'worktrees'))) {
    throw new Error("Worktree .git symlink target is outside this repository's worktree metadata");
  }
  const reference = async (name: string) => (await readFile(join(metadata, name), 'utf8')).trim();
  const shared = await reference('commondir');
  if (!shared || await canonical(resolve(metadata, shared)) !== root) {
    throw new Error('Worktree .git symlink metadata has a different common directory');
  }
  const backlink = resolve(metadata, await reference('gitdir'));
  if (basename(backlink) !== '.git' || await canonical(dirname(backlink)) !== await canonical(directory)) {
    throw new Error('Worktree .git symlink metadata backlink does not name this worktree');
  }
  const folders = await Promise.all([directory, metadata].map(async path => ({ path, info: await stat(path, { bigint: true }) })));
  async function unchanged() {
    for (const { path, info } of folders) if (!same(info, await stat(path, { bigint: true }).catch(() => null))) return false;
    return true;
  }
  const unique = () => `${marker}.openchamber-${randomUUID()}`;
  const contents = `gitdir: ${process.platform === 'win32' ? metadata.replaceAll('\\', '/') : metadata}\n`;
  const temporary = unique();
  await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 });
  const file = await lstat(temporary, { bigint: true });
  async function replace(valid: (entry: string) => Promise<boolean>, install: () => Promise<void>) {
    const claimed = unique();
    await rename(marker, claimed);
    try {
      if (!await unchanged() || !await valid(claimed)) throw new Error('Worktree .git entry changed before removal');
      await install();
    } catch (error) {
      if (await unchanged()) {
        try {
          const entry = await inspect(claimed);
          if (entry?.isSymbolicLink()) await symlink(await readlink(claimed, 'buffer'), marker, 'dir');
          else if (entry?.isFile()) await link(claimed, marker);
          if (entry && same(entry, await inspect(claimed))) await unlink(claimed);
        } catch (restore) { console.warn(`Check worktree .git recovery entry: ${claimed}`, restore); }
      }
      throw error;
    }
    await unlink(claimed).catch(error => console.warn(`Failed to clean up worktree .git recovery entry: ${claimed}`, error));
  }
  const isOriginal = async (entry: string) => same(original, await inspect(entry)) && (await readlink(entry, 'buffer')).equals(target);
  try {
    if (!await isOriginal(marker)) throw new Error('Worktree .git entry changed before removal');
    await replace(isOriginal, () => link(temporary, marker));
  } finally { await rm(temporary, { force: true }); }
  const isFile = async (entry: string) => same(file, await inspect(entry)) && await readFile(entry, 'utf8') === contents;
  return async () => {
    if (await unchanged() && await isFile(marker)) await replace(isFile, () => symlink(target, marker, 'dir'));
  };
}
export function worktreeRemoval({ bootstrap, project, registry, directoryPath, runGitCommand, runChecked, publish,
  isBranchKeptOnWorktreeRemoval }: Dependencies): API['removeWorktree'] {
  const { canonical } = bootstrap;
  const remove = createGitWorktreeRemoval({
    runGit: runGitCommand,
    async assertReachable(root, path) {
      await directoryReachability.assertReachable(path);
      await registry.assertEnumerable(root);
    },
    isRegistered: async (root, path) => !!await project.registered(root, path),
  });
  async function cleanLink(path: string, directory: string) {
    if (!(await inspect(path))?.isSymbolicLink()) return;
    const target = resolve(dirname(path), await readlink(path));
    const pathOf = async (name: string) => join(await canonical(dirname(name)), basename(name));
    if (await pathOf(target) === await pathOf(directory)) await unlink(path);
  }
  return async (directory, input = {}, { bootstrapStore } = {}) => {
    const target = input?.directory && directoryPath(input.directory);
    if (!target) throw new Error('Worktree directory is required');
    await directoryReachability.assertReachable(target);
    await registry.assertEnumerable(directory);
    const path = await canonical(target);
    if (input.cancelSetup === true) await bootstrap.cancel(target);
    await bootstrap.operations.waitForActiveWorktreeBootstrap(target);
    await bootstrap.operations.waitForActiveWorktreeBootstrap(path);
    const { primaryWorktree: root, worktreeRoot, legacyWorktreeRoot } = await project.context(directory, true);
    if (await canonical(root) === path) throw new Error('Cannot remove the primary workspace');
    const matched = await project.registered(root, path);
    const clear = async (dir: string) => {
      const key = await canonical(dir);
      if (bootstrapStore) await bootstrapStore.remove(key);
      bootstrap.states.delete(key);
    };
    const orphan = async (dir: string, registered: boolean) => {
      const inside = (parent: string) => path !== parent && isInsideOrSameDirectory(parent, path);
      const managed = inside(await canonical(legacyWorktreeRoot)) || registered && inside(await canonical(worktreeRoot));
      await clear(dir);
      if (managed && await present(dir) && await canonical(dir) === path) {
        try {
          await rm(dir, { recursive: true, force: true, maxRetries: WORKTREE_BUSY_RETRY_DELAYS_MS.length, retryDelay: WORKTREE_BUSY_RETRY_DELAYS_MS[0] });
        } catch (error) {
          if (error instanceof Error && (isWorktreeBusyError(error.message) || 'code' in error && isWorktreeBusyError(error.code))) {
            throw new Error(WORKTREE_BUSY_MESSAGE);
          }
          throw error;
        }
      }
      await registry.forget(root, dir).catch(error => console.warn('Failed to forget the worktree:', error));
    };
    if (!matched?.worktree) {
      if (input.registeredOnly) throw new Error('Not a registered worktree of this repository');
      if (input.keepUncommittedChanges && await present(target)) throw new Error('Git does not list this folder as a worktree. Its files were kept.');
      await orphan(target, false);
      return true;
    }
    const dir = matched.worktree;
    await project.commands.teardown(dir, input);
    await clear(dir);
    const git = await runGitCommand(dir, ['rev-parse', '--absolute-git-dir']);
    const mark = await readCreateCommand(git.success ? join(normalizeGitOutputPath(git.stdout.trim()), 'openchamber-created-by-command') : null);
    const release = () => disposeWorktree(input.disposeInstance, dir);
    const settle = bootstrap.removing(path);
    try {
      await release();
      const restore = await gitLink(dir, async () => canonical(resolve(root,
        (await runChecked(root, ['rev-parse', '--git-common-dir'], 'Failed to resolve git common directory')).stdout.trim())), canonical);
      try {
        if (!await removeWithCreateCommandLock(mark?.markPath, () => remove(root, target, path, release, input.keepUncommittedChanges))) {
          if (input.keepUncommittedChanges && await present(target)) throw new Error('Git left files in the worktree. Its files were kept.');
          await orphan(target, true);
        }
        if (mark?.link) await cleanLink(mark.link, dir).catch(error => console.warn('Failed to remove the link the worktree create command left:', error));
      } catch (error) {
        await restore?.().catch(reason => console.warn('Failed to restore worktree .git symlink after removal failed:', reason));
        throw error;
      }
    } finally { settle(); }
    await publish(root);
    const branch = cleanBranchName((matched.branchRef || matched.branch || '').trim());
    if (input.deleteLocalBranch === true && branch && !await isBranchKeptOnWorktreeRemoval(root, branch)) {
      await runChecked(root, ['branch', '-D', branch], `Failed to delete local branch ${branch}`);
    }
    return true;
  };
}
