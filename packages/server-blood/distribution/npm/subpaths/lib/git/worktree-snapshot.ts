import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { binding } from '../../native.js';
import type { GitCommandOptions } from './service-contracts.js';
export type { WorktreeState } from '../../../contracts/lib/git/worktree-snapshot.js';

type Factory = typeof import('../../../contracts/lib/git/worktree-snapshot.js').createWorktreeSnapshots;
type Delta = Map<string, { deleted: boolean; mode: string; oid: string }>;
const stagedSides = binding<(raw: string) => string>('git.stagedSides');
const delta = binding<(raw: string) => Delta>('git.treeDelta');
const indexInput = binding<(entries: { path: string; mode: string; oid: string }[]) => string>('git.indexFeed');
const readError = 'Failed to read the worktree state';
export const createWorktreeSnapshots: Factory = ({ runGit, gitEnv, commitEnv }) => {
  async function git(cwd: string, args: string[], options?: GitCommandOptions, failure = readError) {
    const result = await runGit(cwd, args, options);
    if (!result.success) throw new Error(result.message || failure);
    return result.stdout.trim();
  }
  async function stage(cwd: string, head: string, index: string, env: NodeJS.ProcessEnv) {
    const base = await git(cwd, ['rev-parse', `${head}^{tree}`]);
    const dir = await git(cwd, ['rev-parse', '--absolute-git-dir']);
    await copyFile(join(dir, 'index'), index).catch(error => {
      if (error?.code !== 'ENOENT') throw error;
    });
    const tree = await git(cwd, ['write-tree'], { env }, 'The worktree index cannot be read (unresolved conflicts?)');
    await rm(index, { force: true });
    if (tree === base) return '';
    const empty = await git(cwd, ['hash-object', '-t', 'tree', '--stdin'], { input: '' });
    await git(cwd, ['read-tree', '-m', '-i', '--aggressive', empty, head, tree], { env });
    const input = stagedSides(await git(cwd, ['ls-files', '-s', '-z', '--unmerged'], { env }));
    if (input) await git(cwd, ['update-index', '-z', '--index-info'], { env, input });
    return tree;
  }
  const readState: ReturnType<Factory>['readState'] = async (cwd, { withStaged = true } = {}) => {
    const head = await git(cwd, ['rev-parse', '--verify', 'HEAD'], undefined, 'Worktree has no HEAD commit');
    const temp = await mkdtemp(join(os.tmpdir(), 'openchamber-snapshot-'));
    try {
      const index = join(temp, 'index');
      const env = { ...await gitEnv(cwd), GIT_INDEX_FILE: index };
      const staged = withStaged ? await stage(cwd, head, index, env) : '';
      if (!staged) await git(cwd, ['read-tree', head], { env });
      await git(cwd, ['add', '-A'], { env });
      return { head, tree: await git(cwd, ['write-tree'], { env }), staged };
    } finally { await rm(temp, { recursive: true, force: true }).catch(() => undefined); }
  };
  const changes = async (cwd: string, from: string, to: string) =>
    delta(await git(cwd, ['diff-tree', '-r', '-z', '--no-renames', '--ignore-submodules=none', from, to]));
  async function stageAgainWhatNeitherIndexNorFilesHold(cwd: string, head: string, parent: string) {
    const branch = await changes(cwd, head, 'HEAD');
    const staged = [...await changes(cwd, head, parent)].filter(([path, item]) => !item.deleted && !branch.has(path));
    if (!staged.length) return;
    const index = await changes(cwd, parent, await git(cwd, ['write-tree']));
    const missing = staged.filter(([path]) => index.has(path));
    if (!missing.length) return;
    const disk = await changes(cwd, parent, (await readState(cwd, { withStaged: false })).tree);
    const input = indexInput(missing.flatMap(([path, { mode, oid }]) => disk.has(path) ? [{ path, mode, oid }] : []));
    if (input) await git(cwd, ['update-index', '-z', '--index-info'], { input });
  }
  return {
    readState, stageAgainWhatNeitherIndexNorFilesHold,
    async commit(cwd, { head, tree, staged }, message) {
      const env = await commitEnv(cwd);
      const write = (sha: string, title: string, parents: string[]) =>
        git(cwd, ['commit-tree', sha, '-p', head, ...parents, '-m', title], { env }, 'Failed to write snapshot commit');
      const extra = staged ? ['-p', await write(staged, 'OpenChamber staged changes', [])] : [];
      return write(tree, message, extra);
    },
    async applyWithStaged(cwd, archive, parent, env) {
      const result = await runGit(cwd, ['-c', 'apply.whitespace=nowarn', 'stash', 'apply', '--quiet', '--index', archive.commit], { env });
      if (result.success) {
        await stageAgainWhatNeitherIndexNorFilesHold(cwd, archive.head, parent);
        return true;
      }
      if (await git(cwd, ['ls-files', '--unmerged'])) {
        await git(cwd, ['reset', '--quiet', '--hard'], undefined, 'Failed to undo the conflicting restore');
      }
      const staged = await changes(cwd, archive.head, parent);
      const omitted = await changes(cwd, archive.commit, parent);
      if ([...omitted].some(([path, item]) => !item.deleted && staged.has(path))) {
        throw new Error(`The archived changes could not be applied (${result.message || 'git refused'}). The archive is kept.`);
      }
      return false;
    },
  };
};
