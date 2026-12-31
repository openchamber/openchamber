import { stat } from 'node:fs/promises';
import type { Setup } from './git-setup.js';
import { isString } from './lib/shared/guards.js';
import { createSubmoduleArchive } from './lib/git/worktree-archive-submodules.js';
import { assertWorktreeArchiveId, formatWorktreeArchiveMessage, parseArchivedSubmodules, sessionIdListSchema,
  WORKTREE_ARCHIVE_REF_PREFIX } from './lib/git/worktree-archive-record.js';
import { WORKTREE_BUSY_MESSAGE } from './lib/git/worktree-git-removal.js';
import type { createWorktreeSnapshots, WorktreeState } from './lib/git/worktree-snapshot.js';

type API = typeof import('../contracts/lib/git/service.js');
type Archive = Awaited<ReturnType<API['archiveWorktree']>>;
type Inputs = Setup & Pick<API, 'readGitConfigValue' | 'removeWorktree' | 'getGitBinary' | 'buildGitEnv'> & {
  listing(root: string): Promise<Archive[]>;
  toTaskTitle(description?: string): string;
  snapshots: ReturnType<typeof createWorktreeSnapshots>;
  commitEnv(dir: string): Promise<NodeJS.ProcessEnv>;
};
const exists = (dir: string) => stat(dir).then(() => true, () => false);
const failure = (message: string, code: string) => Object.assign(new Error(message), { code });
export function archiveOperations({ bootstrap, project, snapshots, buildGitEnv, getGitBinary, runGitCommand: run, runChecked,
  listing, commitEnv, readGitConfigValue, removeWorktree, toTaskTitle, directoryPath, publish }: Inputs):
  Pick<API, 'archiveWorktree' | 'restoreWorktreeArchive'> {
  const { canonical, states, operations } = bootstrap;
  const modules = createSubmoduleArchive({ runGit: run, gitEnv: buildGitEnv, getGitBinary, commitEnv, snapshots, canonicalPath: canonical });
  const active = new Set<string>();
  const archiveWorktree: API['archiveWorktree'] = async (directory, input = {}, options = {}) => {
    const id = assertWorktreeArchiveId(input?.id);
    const path = input?.directory && directoryPath(input.directory);
    if (!path) throw new Error('Worktree directory is required');
    const { primaryWorktree: root } = await project.context(directory, true);
    const target = await canonical(path);
    if (target === await canonical(root)) throw new Error('Cannot archive the primary workspace');
    if (active.has(target)) throw failure('This worktree is already being archived', 'WORKTREE_ARCHIVE_IN_PROGRESS');
    active.add(target);
    try {
      const entry = await project.registered(root, target);
      if (!entry) throw new Error('Not a worktree of this repository');
      await operations.waitForActiveWorktreeBootstrap(path);
      const status = states.get(await canonical(path));
      if (status?.status === 'failed' && !status.hydration) throw new Error('The worktree did not finish setting up, so it cannot be archived. Delete it instead.');
      const branch = entry.branch || '';
      const description = branch && await readGitConfigValue(root, `branch.${branch}.description`);
      const title = toTaskTitle(description || '') || toTaskTitle(isString(input.title) ? input.title : '');
      const record = { path, branch, title, archivedAt: Date.now(), sessionIds: sessionIdListSchema.parse(input.sessionIds) };
      const ref = WORKTREE_ARCHIVE_REF_PREFIX + id;
      async function save(dir: string, state: WorktreeState, message: string) {
        const commit = await snapshots.commit(dir, state, message);
        await runChecked(dir, ['update-ref', ref, commit, ''], 'Failed to store snapshot ref');
        return { commit, head: state.head };
      }
      const snapshot = entry.prunable && !await exists(path)
        ? await save(root, { head: entry.head || '', tree: (await runChecked(root,
          ['rev-parse', `${entry.head}^{tree}`], 'Failed to read the worktree head')).stdout.trim() }, formatWorktreeArchiveMessage(record))
        : await modules.archive(root, id, path, (state, records) => save(path, state, formatWorktreeArchiveMessage(record, records)));
      try { await removeWorktree(directory, { directory: path, deleteLocalBranch: false, disposeInstance: input.disposeInstance }, options); }
      catch (error) {
        const tree = (await run(root, ['rev-parse', `${snapshot.commit}^{tree}`])).stdout.trim();
        if (await exists(path) && await project.registered(root, target) && (await snapshots.readState(path).catch(() => null))?.tree === tree) {
          await run(root, ['update-ref', '-d', ref, snapshot.commit]);
          await modules.discard(root, id);
          throw error;
        }
        const reason = error instanceof Error ? error.message : String(error);
        throw failure(reason === WORKTREE_BUSY_MESSAGE
          ? `The worktree folder could not be removed completely (${reason}). It is archived; restore it once nothing holds the folder.`
          : `The worktree is archived, but its folder ${path} could not be deleted completely: ${reason}`, 'WORKTREE_ARCHIVE_PARTIAL');
      }
      return { id, ref, ...snapshot, ...record, branchExists: !!branch };
    } finally { active.delete(target); }
  };
  async function apply(path: string, entry: Archive) {
    await operations.waitForActiveWorktreeBootstrap(path);
    if (states.get(await canonical(path))?.status === 'failed') {
      throw new Error('The worktree did not finish setting up, so its archived changes were not applied. The archive is kept.');
    }
    const trees = await runChecked(path, ['rev-parse', `${entry.commit}^{tree}`, `${entry.head}^{tree}`, `${entry.commit}^@`], 'Failed to read the worktree archive');
    const [tree, head, , staged] = trees.stdout.trim().split('\n');
    const env = await commitEnv(path);
    if (staged && await snapshots.applyWithStaged(path, entry, staged, env)) return false;
    if (tree === head) return false;
    const result = await run(path, ['cherry-pick', '--no-commit', ...staged ? ['-m', '1'] : [], entry.commit], { env });
    if (result.success) {
      await runChecked(path, ['reset', '--quiet'], 'Failed to unstage the restored changes');
      if (staged) await snapshots.stageAgainWhatNeitherIndexNorFilesHold(path, entry.head, staged);
      return false;
    }
    const unmerged = await run(path, ['ls-files', '--unmerged']);
    if (!unmerged.success || !unmerged.stdout.trim()) throw new Error(`The archived changes could not be applied (${result.message || 'git refused'}). The archive is kept.`);
    return true;
  }
  return {
    archiveWorktree,
    async restoreWorktreeArchive(directory, input = {}) {
      const path = directoryPath(directory);
      if (!path) throw new Error('Worktree directory is required');
      let root: string;
      let entry: Archive;
      let conflicts: boolean;
      try {
        root = (await project.context(path, true)).primaryWorktree;
        const id = assertWorktreeArchiveId(input?.id);
        const found = (await listing(root)).find(item => item.id === id);
        if (!found) throw failure('Worktree archive not found', 'WORKTREE_ARCHIVE_NOT_FOUND');
        entry = found;
        conflicts = await apply(path, entry);
        await modules.restore(path, root, id, async () => parseArchivedSubmodules(
          (await runChecked(root, ['show', '-s', '--format=%B', entry.commit], 'Failed to read the worktree archive')).stdout));
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'WORKTREE_ARCHIVE_NOT_FOUND') throw error;
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), { code: 'WORKTREE_ARCHIVE_NOT_APPLIED' });
      }
      await run(root, ['update-ref', '-d', entry.ref, entry.commit]);
      await modules.discard(root, entry.id);
      await publish(root);
      return { id: entry.id, conflicts };
    },
  };
}
