import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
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
async function identity(path: string) {
  const info = await fsp.stat(path);
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}`;
}
const present = (path: string) => fsp.stat(path).catch(() => null);
const inspect = (path: string) => fsp.lstat(path, { bigint: true }).catch(error => {
  if (error?.code !== 'ENOENT') throw error;
  return null;
});
const same = (left: { dev: bigint; ino: bigint }, right: { dev: bigint; ino: bigint } | null) =>
  left.dev === right?.dev && left.ino === right.ino;
async function gitLink(directory: string, common: () => Promise<string>, canonical: Dependencies['bootstrap']['canonical']) {
  const gitEntry = join(directory, '.git');
  const linkStat = await fsp.lstat(gitEntry).catch((error: NodeJS.ErrnoException) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!linkStat?.isSymbolicLink() || !(await fsp.stat(gitEntry)).isDirectory()) return null;

  const linkTarget = await fsp.readlink(gitEntry, { encoding: 'buffer' });
  const metadataDirectory = await fsp.realpath(gitEntry);
  const commonDirectory = await common();
  const metadataRoot = await canonical(join(commonDirectory, 'worktrees'));
  if (await canonical(dirname(metadataDirectory)) !== metadataRoot) {
    throw new Error("Worktree .git symlink target is outside this repository's worktree metadata");
  }
  const commonDir = (await fsp.readFile(join(metadataDirectory, 'commondir'), 'utf8')).trim();
  if (!commonDir || await canonical(resolve(metadataDirectory, commonDir)) !== commonDirectory) {
    throw new Error('Worktree .git symlink metadata has a different common directory');
  }
  const backlink = (await fsp.readFile(join(metadataDirectory, 'gitdir'), 'utf8')).trim();
  const backlinkPath = resolve(metadataDirectory, backlink);
  if (!backlink || basename(backlinkPath) !== '.git' || await canonical(dirname(backlinkPath)) !== await canonical(directory)) {
    throw new Error('Worktree .git symlink metadata backlink does not name this worktree');
  }
  const worktreeStat = await fsp.stat(directory);
  const metadataStat = await fsp.stat(metadataDirectory);
  const sameStat = (left: { dev: number; ino: number } | null, right: { dev: number; ino: number } | null) =>
    left?.dev === right?.dev && left?.ino === right?.ino;
  const sameDirectoriesExist = async () => {
    const [currentWorktree, currentMetadata] = await Promise.all([
      fsp.stat(directory).catch(() => null), fsp.stat(metadataDirectory).catch(() => null),
    ]);
    return currentWorktree?.isDirectory() && sameStat(currentWorktree, worktreeStat)
      && currentMetadata?.isDirectory() && sameStat(currentMetadata, metadataStat);
  };
  const restoreClaimedEntry = async (claimedEntry: string) => {
    const claimedStat = await fsp.lstat(claimedEntry);
    if (claimedStat.isSymbolicLink()) {
      const claimedTarget = await fsp.readlink(claimedEntry, { encoding: 'buffer' });
      await fsp.symlink(claimedTarget, gitEntry);
      const currentLink = await fsp.lstat(claimedEntry).catch(() => null);
      return Boolean(currentLink?.isSymbolicLink() && sameStat(currentLink, claimedStat)
        && (await fsp.readlink(claimedEntry, { encoding: 'buffer' })).equals(claimedTarget));
    }
    if (claimedStat.isFile()) {
      await fsp.link(claimedEntry, gitEntry);
      return true;
    }
    return false;
  };
  const contents = `gitdir: ${process.platform === 'win32' ? metadataDirectory.replaceAll('\\', '/') : metadataDirectory}\n`;
  const temporaryEntry = `${gitEntry}.openchamber-${randomUUID()}`;
  const claimedLinkEntry = `${gitEntry}.openchamber-${randomUUID()}`;
  let temporaryIdentity: string | null = null;
  let claimedLink = false;
  let releaseLinkClaim: boolean | undefined = false;
  try {
    await fsp.writeFile(temporaryEntry, contents, { flag: 'wx', mode: 0o600 });
    temporaryIdentity = await identity(temporaryEntry);
    const currentLink = await fsp.lstat(gitEntry);
    if (!currentLink.isSymbolicLink() || !sameStat(currentLink, linkStat)
      || !(await fsp.readlink(gitEntry, { encoding: 'buffer' })).equals(linkTarget)) {
      throw new Error('Worktree .git entry changed before removal');
    }
    await fsp.rename(gitEntry, claimedLinkEntry);
    claimedLink = true;
    const capturedLink = await fsp.lstat(claimedLinkEntry);
    if (!capturedLink.isSymbolicLink() || !sameStat(capturedLink, linkStat)
      || !(await fsp.readlink(claimedLinkEntry, { encoding: 'buffer' })).equals(linkTarget)
      || !await sameDirectoriesExist()) {
      throw new Error('Worktree .git entry changed before removal');
    }
    await fsp.link(temporaryEntry, gitEntry);
    releaseLinkClaim = true;
  } catch (error) {
    if (claimedLink && await sameDirectoriesExist()) {
      try {
        releaseLinkClaim = await restoreClaimedEntry(claimedLinkEntry);
      } catch (restoreError) {
        if ((restoreError as NodeJS.ErrnoException)?.code !== 'EEXIST') {
          console.warn('Failed to restore claimed worktree .git entry before removal:', restoreError);
        }
      }
    }
    throw error;
  } finally {
    if (claimedLink) {
      if (releaseLinkClaim) {
        await fsp.unlink(claimedLinkEntry).catch((error: NodeJS.ErrnoException) => {
          if (error?.code !== 'ENOENT') {
            console.warn(`Failed to clean up worktree .git recovery entry: ${claimedLinkEntry}`, error);
          }
        });
      } else {
        console.warn(`Check worktree .git recovery entry: ${claimedLinkEntry}`);
      }
    }
    await fsp.rm(temporaryEntry, { force: true }).catch((error) => {
      console.warn('Failed to clean up temporary worktree gitdir file:', error);
    });
  }

  return async () => {
    const isTemporaryFile = async (entry: string) => {
      const stat = await fsp.lstat(entry).catch(() => null);
      return Boolean(stat?.isFile() && await identity(entry) === temporaryIdentity
        && await fsp.readFile(entry, 'utf8') === contents);
    };
    if (!await sameDirectoriesExist() || !await isTemporaryFile(gitEntry)) return;

    const claimedEntry = `${gitEntry}.openchamber-${randomUUID()}`;
    try {
      await fsp.rename(gitEntry, claimedEntry);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
      throw error;
    }

    let releaseClaim: boolean | undefined = false;
    try {
      if (!await sameDirectoriesExist()) return;
      if (!await isTemporaryFile(claimedEntry)) {
        releaseClaim = await restoreClaimedEntry(claimedEntry);
        return;
      }
      try {
        await fsp.symlink(linkTarget, gitEntry, 'dir');
        releaseClaim = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') {
          releaseClaim = await isTemporaryFile(claimedEntry);
          return;
        }
        if (await sameDirectoriesExist()) {
          await fsp.link(claimedEntry, gitEntry);
          releaseClaim = true;
        }
        throw error;
      }
    } finally {
      if (releaseClaim) {
        await fsp.unlink(claimedEntry);
      } else {
        console.warn(`Check worktree .git recovery entry: ${claimedEntry}`);
      }
    }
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
    const target = resolve(dirname(path), await fsp.readlink(path));
    const pathOf = async (name: string) => join(await canonical(dirname(name)), basename(name));
    if (await pathOf(target) === await pathOf(directory)) await fsp.unlink(path);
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
          await fsp.rm(dir, { recursive: true, force: true, maxRetries: WORKTREE_BUSY_RETRY_DELAYS_MS.length, retryDelay: WORKTREE_BUSY_RETRY_DELAYS_MS[0] });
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
