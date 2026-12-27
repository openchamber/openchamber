import { createHash, randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { GitCommandOptions, GitCommandResult } from '../git/service-contracts.js';
import { LANDING_WORKTREE_PREFIX } from '../git/repository-paths.js';
import { buildGitEnv, resolvePrimaryWorktreeRoot, runGitCommand, worktreeRegistry } from '../git/service.js';
import { createWorktreeSnapshots, type WorktreeState } from '../git/worktree-snapshot.js';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'OpenChamber', GIT_AUTHOR_EMAIL: 'snapshot@openchamber.local',
  GIT_COMMITTER_NAME: 'OpenChamber', GIT_COMMITTER_EMAIL: 'snapshot@openchamber.local',
};
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
const SCAN_DATE = '2000-01-01T00:00:00Z';
const refOf = (id: string) => `refs/openchamber/landing/${id}`;
const words = (value: string) => value.replace(/\s+/g, ' ').trim();
const subject = (value: string) => words(value.trim().split(/\n\s*\n/)[0] ?? '');
const lines = (value: string) => value.split('\n').filter(Boolean);

export type Forwarded = { state: 'landed' } | { state: 'moved' } | { state: 'held'; why: string };
export type Composed = { state: 'ready'; commit: string } | { state: 'same' } | { state: 'conflict'; files: string[] };

const snapshots = createWorktreeSnapshots({ runGit: runGitCommand, gitEnv: buildGitEnv, commitEnv: async (directory) => ({ ...await buildGitEnv(directory), ...IDENTITY }) });

async function git(directory: string, args: string[], options?: GitCommandOptions) {
  const result = await runGitCommand(directory, args, options);
  if (!result.success) throw new Error(result.message || result.stderr.trim() || `git ${args[0]} failed`);
  return result.stdout.trim();
}

export async function readCopy(directory: string) {
  const real = await fsp.realpath(directory).catch(() => null);
  if (!real) return null;
  const top = await runGitCommand(real, ['rev-parse', '--show-toplevel']);
  if (!top.success || !top.stdout.trim()) return null;
  const [{ root }, branch] = await Promise.all([resolvePrimaryWorktreeRoot(real), runGitCommand(real, ['symbolic-ref', '--quiet', '--short', 'HEAD'])]);
  return { top: top.stdout.trim(), project: await fsp.realpath(root).catch(() => root), branch: branch.stdout.trim() };
}

export const unmergedFiles = async (directory: string) => lines(await git(directory, ['diff', '--name-only', '--diff-filter=U']));

export const readState = (directory: string) => snapshots.readState(directory, { withStaged: false });

export const makeSnapshot = (directory: string, state: WorktreeState) => snapshots.commit(directory, state, 'OpenChamber landing snapshot');

export const keepSnapshot = (directory: string, id: string, commit: string) => git(directory, ['update-ref', refOf(id), commit]);

export const discardSnapshot = (project: string, id: string) => runGitCommand(project, ['update-ref', '-d', refOf(id)]);

export async function branchTip(project: string, branch: string) {
  const { success, stdout } = await runGitCommand(project, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`]);
  return success ? stdout.trim() : null;
}

export async function branchTips(project: string, branch: string) {
  const listed = await git(project, ['for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`, `refs/remotes/*/${branch}`]);
  return [...new Set(lines(listed))];
}

const mergeTree = async (project: string, tip: string, snapshot: string) => {
  const result: GitCommandResult = await runGitCommand(project, ['merge-tree', '--write-tree', '--name-only', '--no-messages', tip, snapshot]);
  const [tree = '', ...files] = lines(result.stdout);
  if (result.success) return { tree, files: [] };
  if (result.exitCode === 1 && tree) return { tree: null, files };
  throw new Error(result.message || 'git could not merge the change. OpenChamber needs git 2.38 or newer to land it.');
};

const treeOf = (project: string, commit: string) => git(project, ['rev-parse', `${commit}^{tree}`]);

export async function holderOf(project: string, tips: string[], snapshot: string) {
  for (const tip of tips) {
    const { tree } = await mergeTree(project, tip, snapshot);
    if (tree && tree === await treeOf(project, tip)) return tip;
  }
  return null;
}

export async function compose(project: string, tip: string, snapshot: string, message: string): Promise<Composed> {
  const { tree, files } = await mergeTree(project, tip, snapshot);
  if (!tree) return { state: 'conflict', files };
  if (tree === await treeOf(project, tip)) return { state: 'same' };
  const args = ['commit-tree', tree, '-p', tip, '-F', '-'];
  const own = await runGitCommand(project, args, { input: message });
  if (own.success) return { state: 'ready', commit: own.stdout.trim() };
  return { state: 'ready', commit: await git(project, args, { input: message, env: { ...await buildGitEnv(project), ...IDENTITY } }) };
}

export async function checkOut(root: string, project: string, branch: string, commit: string) {
  const name = LANDING_WORKTREE_PREFIX + createHash('sha256').update(`${project}\0${branch}`).digest('hex').slice(0, 12);
  const directory = path.join(root, name);
  await fsp.mkdir(root, { recursive: true });
  const current = await readCopy(directory);
  if (current?.top === await fsp.realpath(directory).catch(() => null) && current?.project === project) {
    const moved = await runGitCommand(directory, [...NO_HOOKS, 'checkout', '--quiet', '--force', '--detach', commit]);
    if (moved.success && (await runGitCommand(directory, ['clean', '-fdq'])).success) return directory;
  }
  await fsp.rm(directory, { recursive: true, force: true });
  await worktreeRegistry.forget(project, directory);
  await worktreeRegistry.add(project, [...NO_HOOKS, 'worktree', 'add', '--quiet', '--detach', directory, commit], directory, 'Could not make the worktree for the proof');
  return directory;
}

export const isWithin = async (directory: string, commit: string, tip: string) => (await runGitCommand(directory, ['merge-base', '--is-ancestor', commit, tip])).success;

export const isOnBranch = (project: string, branch: string, commit: string) => isWithin(project, commit, `refs/heads/${branch}`);

const checkoutOf = async (project: string, branch: string) =>
  (await worktreeRegistry.list(project)).find(({ branchRef }) => branchRef === `refs/heads/${branch}`)?.worktree ?? null;

export async function forward(project: string, branch: string, commit: string): Promise<Forwarded> {
  if (await isOnBranch(project, branch, commit)) return { state: 'landed' };
  const tip = await branchTip(project, branch);
  if (!tip || await git(project, ['rev-parse', `${commit}^`]) !== tip) return { state: 'moved' };
  const checkout = await checkoutOf(project, branch);
  if (checkout) {
    const dirty = lines(await git(checkout, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=no']));
    if (dirty.length) return { state: 'held', why: `${branch} is checked out in ${checkout}, which has ${dirty.length} changed file${dirty.length === 1 ? '' : 's'}. It lands when that folder is clean.` };
  }
  const moved = checkout
    ? await runGitCommand(checkout, [...NO_HOOKS, 'merge', '--ff-only', '--no-overwrite-ignore', '--quiet', commit])
    : await runGitCommand(project, ['fetch', '--quiet', '--no-write-fetch-head', '.', `${commit}:refs/heads/${branch}`]);
  if (await isOnBranch(project, branch, commit)) return { state: 'landed' };
  if (await branchTip(project, branch) !== tip) return { state: 'moved' };
  return { state: 'held', why: `git would not move ${branch}: ${words(moved.message || moved.stderr || 'no reason given').slice(0, 400)}` };
}

export async function findLanded(project: string, branch: string, startTips: string[], { message, snapshot }: { message: string; snapshot: string | null }) {
  const tips = await branchTips(project, branch);
  if (!tips.length) return null;
  const log = await git(project, ['log', '-n', '500', '--format=%H%x00%B%x01', ...tips, ...startTips.map((tip) => `^${tip}`)]);
  for (const entry of log.split('\x01')) {
    const [commit = '', body = ''] = entry.trim().split('\0');
    if (!commit || !snapshot || subject(body) !== subject(message)) continue;
    if (await holderOf(project, [commit], snapshot)) return commit;
  }
  return null;
}

export interface CopyChanges { directory: string; touched: number; state: WorktreeState }

export async function readChanges(directory: string, project: string, tips: string[], landedTree: (tree: string) => boolean): Promise<CopyChanges | null> {
  const status = await git(directory, ['--no-optional-locks', 'status', '--porcelain', '-z']);
  const head = await git(directory, ['rev-parse', '--verify', 'HEAD']);
  if (!status) {
    for (const tip of tips) if ((await runGitCommand(project, ['merge-base', '--is-ancestor', head, tip])).success) return null;
  }
  const state = await readState(directory);
  if (landedTree(state.tree)) return null;
  const env = { ...await buildGitEnv(directory), ...IDENTITY, GIT_AUTHOR_DATE: SCAN_DATE, GIT_COMMITTER_DATE: SCAN_DATE };
  const snapshot = await git(directory, ['commit-tree', state.tree, '-p', head, '-m', 'OpenChamber landing check'], { env });
  if (await holderOf(project, tips, snapshot)) return null;
  return { directory, touched: await lastTouched(directory, status), state };
}

async function lastTouched(directory: string, status: string) {
  const files = status.split('\0').filter((entry) => /^[ A-Z?!]{2} /.test(entry)).map((entry) => path.join(directory, entry.slice(3)));
  const times = await Promise.all(files.map(async (file) => (await fsp.lstat(file).catch(() => null))?.mtimeMs ?? 0));
  const committed = Number(await git(directory, ['log', '-1', '--format=%ct', 'HEAD'])) * 1000;
  return Math.max(status ? 0 : committed, ...times) || committed;
}

export const landingId = () => `land_${randomUUID()}`;
