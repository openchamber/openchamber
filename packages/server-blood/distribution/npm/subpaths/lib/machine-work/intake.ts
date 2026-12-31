import crypto from 'node:crypto';
import syncFs from 'node:fs';
import fs from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { IntakeError } from '../../machine-intake.js';
import { accept, type Refusal } from '../../machine-refusal.js';
import { binding } from '../../native.js';
import { cleanBranchName } from '../git/existing-branch-refs.js';
import { createWorktree, getWorktreeBootstrapStatus, getWorktrees, isBranchKeptOnWorktreeRemoval, removeWorktree,
  runGitCommand, waitForActiveWorktreeBootstrap } from '../git/service.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { normalizeRepositoryUrl } from '../projects/repository-identity.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { SessionProject } from '../projects/contracts.js';
import type * as API from '../../../contracts/lib/machine-work/intake.js';
export { IntakeError, MAX_CARRIED_FILE_BYTES, MAX_CARRIED_TOTAL_BYTES } from '../../machine-intake.js';
export type { CheckoutRollback, MoveDestination } from '../../../contracts/lib/machine-work/intake.js';

type Input = Parameters<typeof API.prepareCheckout>[0];
type Rollback = API.CheckoutRollback;
type Checkout = Extract<Rollback, { kind: 'checkout' }>;
type Carried = Input['untracked'][number] & { bytes: Buffer };
type Undo = { current?: Rollback; remember: (next: Rollback) => void };

const movedBranches = binding<(branch: string | null, commit: string, clean: typeof cleanBranchName) => string[]>('machineWork.movedBranches');
const branchRefs = binding<(branch: string) => string[]>('machineWork.branchRefs');
const refClash = binding<(refs: string[], listed: string) => boolean>('machineWork.refClash');
const fetchFailure = binding<(identity: string | null, stderr: string) => string>('machineWork.fetchFailure');
const carryRefusal = binding<(patch: number, files: Carried[], windows: boolean) => Refusal | null>('machineWork.carryRefusal');
const changedPaths = binding<(stdout: string) => string[] | null>('machineWork.changedPaths');
const branchTip = binding<(stdout: string, ref: string) => string | null>('machineWork.branchTip');
const rollbackState = binding<(rollback: Checkout, head: string | null) => 'changed' | 'done' | 'restore'>('machineWork.rollbackState');

const text = z.string();
const directory = text.min(1).max(4096);
export const INTAKE_ROUTE = '/api/openchamber/node';
const registration = z.object({ directory, label: text.trim().max(200).optional() });
export const moveFilesSchema = z.array(z.object({
  path: text.min(1).max(1024), content: text, mode: z.number().int().min(0).max(0o777).optional(),
})).max(500);
export const moveDestinationSchema = z.enum(['existing', 'worktree']);
export const moveCheckoutHolderSchema = z.object({
  directory: text, dirty: z.boolean(), headMatchesCommit: z.boolean(), diverged: z.boolean(),
});
export const prepareSchema = z.object({
  directory, branch: text.trim().min(1).max(250).nullable(), commit: text.regex(/^[0-9a-f]{40}$/), patch: text.nullable(),
  untracked: moveFilesSchema, destination: moveDestinationSchema.optional(),
});
export const checkoutRollbackSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('worktree'), project: text, directory: text, createdBranch: text.optional(), createdTip: text.optional(),
    rewind: z.object({ branch: text, head: text, appliedHead: text }).optional(),
  }),
  z.object({
    kind: z.literal('checkout'), directory: text, head: text, appliedHead: text,
    tracked: z.array(text), added: z.array(text), newDirectories: z.array(text),
  }),
]);

const slashes = (path: string) => path.replaceAll('\\', '/');
const unsaved = () => new IntakeError('import_failed', 'The destination could not save the working changes durably', 503);
const dirty = (message: string) => new IntakeError('checkout_dirty', message);
const diverged = (message: string) => new IntakeError('branch_diverged', message);
const leaves = (path: string) => path.startsWith('..') || isAbsolute(path);
const git = (cwd: string, ...args: string[]) => runGitCommand(cwd, args);
const passes = async (cwd: string, ...args: string[]) => (await git(cwd, ...args)).success;
async function required(cwd: string, ...args: string[]) {
  const result = await git(cwd, ...args);
  if (!result.success) throw unsaved();
  return result.stdout;
}
async function revision(cwd: string, ...args: string[]) {
  const result = await git(cwd, 'rev-parse', ...args);
  return result.success ? result.stdout.trim() : null;
}
const headOf = (cwd: string) => revision(cwd, 'HEAD');
const localBranch = (project: string, branch: string) => revision(project, '--verify', '--quiet', `refs/heads/${branch}`);
const hasCommit = (project: string, commit: string) => passes(project, 'cat-file', '-e', `${commit}^{commit}`);
const follows = (cwd: string, from: string, to: string) => passes(cwd, 'merge-base', '--is-ancestor', from, to);
async function isClean(cwd: string) {
  const status = await git(cwd, 'status', '--porcelain');
  return status.success && !status.stdout.trim();
}
async function assertRepository(root: string) {
  const top = await revision(root, '--show-toplevel');
  if (top === null || resolve(top) !== resolve(root)) throw new IntakeError('not_a_repository', `${root} is not a repository root there`, 400);
}
async function holderOf(project: string, branch: string) {
  const trees = await getWorktrees(project);
  return trees.find(tree => tree.branch === branch || tree.branch === `refs/heads/${branch}`) ?? null;
}

export const insideRoot: typeof API.insideRoot = (root, path) => {
  const name = slashes(path);
  const outside = () => new IntakeError('invalid_path', `${path} is not a path inside the project`, 400);
  if (isAbsolute(name) || /^[a-z]:/i.test(name)) throw outside();
  const target = resolve(root, name);
  const inside = relative(root, target);
  if (!inside || leaves(inside)) throw outside();
  if (inside.split(sep).includes('.git')) throw new IntakeError('invalid_path', `${path} is inside .git`, 400);
  return target;
};
const inspect = (path: string) => fs.lstat(path).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
  throw error;
});
async function existing(path: string): Promise<string> {
  const real = await fs.realpath(path).catch(() => null);
  const parent = dirname(path);
  return real ?? (parent === path ? path : existing(parent));
}
async function locate(root: string, path: string) {
  const target = insideRoot(root, path);
  const [base, parent] = await Promise.all([fs.realpath(root), existing(dirname(target))]);
  if (leaves(relative(base, parent))) throw new IntakeError('invalid_path', `${path} leads out of the project through a link there`);
  return target;
}

async function clashes(project: string, branch: string, active: Set<string>) {
  if (active.has(branch) || !await passes(project, 'check-ref-format', '--branch', branch)) return true;
  const refs = branchRefs(branch);
  if (!refs.length) return true;
  const listed = await git(project, 'for-each-ref', '--format=%(refname)', ...refs);
  if (!listed.success) throw new IntakeError('worktree_failed', 'Could not inspect destination branches');
  return refClash(refs, listed.stdout);
}
export const inspectMoveCheckout: typeof API.inspectMoveCheckout = async (path, branch, commit) => {
  const result: Awaited<ReturnType<typeof API.inspectMoveCheckout>> = { holder: null, branchDiverged: false, branchClash: false };
  if (!branch) return result;
  const project = resolve(path);
  const [holder, known] = await Promise.all([holderOf(project, branch).catch(() => null), hasCommit(project, commit).catch(() => false)]);
  if (holder?.path) {
    const [head, clean] = await Promise.all([headOf(holder.path), isClean(holder.path)]);
    const headMatchesCommit = head === commit;
    const apart = !headMatchesCommit && known && (!head || !await follows(holder.path, head, commit));
    result.holder = { directory: slashes(holder.path), dirty: !clean, headMatchesCommit, diverged: apart };
    return result;
  }
  const tip = await localBranch(project, branch);
  if (tip === null) result.branchClash = await clashes(project, branch, new Set());
  else result.branchDiverged = known && !await follows(project, tip, commit);
  return result;
};
async function freeBranch(project: string, branch: string | null, commit: string) {
  const active = new Set((await getWorktrees(project)).map(tree => (tree.branch || '').replace(/^refs\/heads\//, '').trim()).filter(Boolean));
  for (const base of movedBranches(branch, commit, cleanBranchName)) {
    for (let index = 1; index <= 64; index++) {
      const name = index === 1 ? base : `${base}-${index}`;
      if (!await clashes(project, name, active)) return name;
    }
  }
  const name = `moved-${commit.slice(0, 8)}-${crypto.randomBytes(4).toString('hex')}`;
  if (await clashes(project, name, active)) throw new IntakeError('worktree_failed', 'Could not allocate a unique branch name for the new worktree');
  return name;
}

async function dropBranch(project: string, branch: string, created: string | undefined) {
  const ref = `refs/heads/${branch}`;
  const tip = async () => branchTip(await required(project, 'for-each-ref', '--format=%(refname) %(objectname)', ref), ref);
  const current = await tip();
  if (!created || current && current !== created) return;
  if (current) {
    if (await isBranchKeptOnWorktreeRemoval(project, branch)) return;
    if (!await passes(project, 'update-ref', '--no-deref', '-d', ref, created)) {
      if (await tip() === created) throw unsaved();
      return;
    }
  }
  if (!await holderOf(project, branch)) {
    await git(project, 'config', '--remove-section', `branch.${branch}`);
  } else if (!await passes(project, 'update-ref', '--no-deref', ref, created, '0'.repeat(created.length)) && !await tip()) throw unsaved();
}
async function undoWorktree({ project, directory: path, createdBranch, createdTip, rewind }: Extract<Rollback, { kind: 'worktree' }>) {
  await removeWorktree(project, { directory: path });
  if (createdBranch !== undefined) await dropBranch(project, createdBranch, createdTip);
  if (!rewind) return;
  const ref = `refs/heads/${rewind.branch}`;
  const current = await git(project, 'rev-parse', '--verify', ref);
  if (current.stdout.trim() !== rewind.head && !await passes(project, 'update-ref', ref, rewind.head, rewind.appliedHead)) {
    throw dirty('The destination branch changed during the move');
  }
}
export const restoreMoveCheckout: typeof API.restoreMoveCheckout = async rollback => {
  if (rollback.kind === 'worktree') return undoWorktree(rollback);
  const { directory: root, tracked, added, newDirectories } = rollback;
  const head = await headOf(root);
  const state = rollbackState(rollback, head);
  if (state === 'changed') throw dirty('The destination branch changed during the move');
  if (state === 'done') return;
  for (const name of added) {
    const target = await locate(root, name);
    const found = await inspect(target);
    if (found && !found.isDirectory()) await fs.unlink(target);
  }
  for (const name of newDirectories) {
    const target = await locate(root, name);
    if ((await inspect(target))?.isDirectory()) await fs.rmdir(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOTEMPTY' && error.code !== 'ENOENT') throw error;
    });
  }
  const paths = [...tracked, ...added];
  if (paths.length) await required(root, '--literal-pathspecs', 'reset', 'HEAD', '--', ...paths);
  if (tracked.length) await required(root, '--literal-pathspecs', 'restore', '--worktree', '--', ...tracked);
  if (head !== rollback.head) await required(root, 'reset', '--keep', rollback.head);
};
async function planUndo(root: string, commit: string, paths: string[], previous: Rollback | undefined): Promise<Checkout> {
  const index = new Set((await required(root, 'ls-files', '-z')).split('\0'));
  const tracked: string[] = [], added: string[] = [];
  const folders = new Set<string>();
  for (const name of new Set(paths)) {
    const target = await locate(root, name);
    if (index.has(name)) tracked.push(name);
    else {
      const found = await inspect(target);
      if (found && !found.isDirectory()) throw new IntakeError('file_exists', `${name} already exists there`);
      added.push(name);
    }
    let parent = dirname(target);
    while (parent !== root && !(await inspect(parent))?.isDirectory()) {
      folders.add(relative(root, parent));
      parent = dirname(parent);
    }
  }
  return {
    kind: 'checkout', directory: root, head: previous?.kind === 'checkout' ? previous.head : commit, appliedHead: commit,
    tracked, added, newDirectories: [...folders].sort((left, right) => right.length - left.length),
  };
}

async function flush(path: string, flags: number) {
  const file = await fs.open(path, flags);
  try { await file.sync(); } finally { await file.close(); }
}
async function saveDurably(root: string, paths: Iterable<string>) {
  const folders = new Set<string>();
  try {
    for (const name of paths) {
      const target = await locate(root, name);
      if ((await inspect(target))?.isFile()) await flush(target, syncFs.constants.O_RDONLY | syncFs.constants.O_NOFOLLOW);
      let parent = dirname(target);
      while (!(await inspect(parent))?.isDirectory()) parent = dirname(parent);
      parent = await fs.realpath(parent);
      while (!folders.has(parent)) {
        folders.add(parent);
        parent = dirname(parent);
      }
    }
    for (const folder of [...folders].sort((left, right) => right.length - left.length)) {
      await flush(folder, syncFs.constants.O_RDONLY | syncFs.constants.O_DIRECTORY);
    }
  } catch { throw unsaved(); }
}

async function advance(root: string, commit: string, branch: string, before: (head: string) => void) {
  const head = await headOf(root);
  if (head === commit) return;
  if (!await isClean(root)) throw dirty(`${branch} is checked out at ${root} with changes of its own; commit or stash them there first`);
  if (!head || !await follows(root, head, commit)) throw diverged(`${branch} at ${root} went another way than this commit; it is left as it is`);
  before(head);
  const merged = await git(root, 'merge', '--ff-only', '--no-overwrite-ignore', commit);
  if (!merged.success) throw diverged(merged.stderr.trim() || `${branch} could not move to the commit`);
}
async function ready(path: string) {
  await waitForActiveWorktreeBootstrap(path);
  const { status, error } = await getWorktreeBootstrapStatus(path);
  if (status === 'failed') throw new IntakeError('worktree_failed', `The worktree there could not be prepared${error ? `: ${error}` : ''}`);
  return path;
}
async function checkoutFor({ branch, commit, destination }: Input, project: string, undo: Undo) {
  if (!branch || destination === 'worktree') {
    const name = await freeBranch(project, branch, commit);
    const tree = await createWorktree(project, { mode: 'new', branchName: name, worktreeName: name, startRef: commit, setUpstream: false });
    undo.remember({ kind: 'worktree', project, directory: tree.path, createdBranch: tree.branch || name, createdTip: commit });
    return ready(tree.path);
  }
  const holder = await holderOf(project, branch);
  if (holder?.path) {
    await advance(holder.path, commit, branch, head => undo.remember({
      kind: 'checkout', directory: holder.path, head, appliedHead: commit, tracked: [], added: [], newDirectories: [],
    }));
    return holder.path;
  }
  const tip = await localBranch(project, branch);
  if (tip !== null && !await follows(project, tip, commit)) throw diverged(`${branch} there went another way than this commit; it is left as it is`);
  if (tip === null && await clashes(project, branch, new Set())) {
    throw new IntakeError('branch_name_conflict', `${branch} conflicts with another branch name there`);
  }
  const names = { branchName: branch, worktreeName: branch };
  const tree = await createWorktree(project, tip === null
    ? { mode: 'new', ...names, startRef: commit } : { mode: 'existing', existingBranch: branch, ...names });
  const saved = { kind: 'worktree' as const, project, directory: tree.path };
  undo.remember(tip === null ? { ...saved, createdBranch: tree.branch || branch, createdTip: commit } : saved);
  await ready(tree.path);
  await advance(tree.path, commit, branch, head => undo.remember({ ...saved, rewind: { branch, head, appliedHead: commit } }));
  return tree.path;
}

const apply = (root: string, patch: string, ...options: string[]) => runGitCommand(root, ['apply', ...options, '-'], { input: patch });
async function patchPaths(root: string, patch: string) {
  const paths: string[] = [];
  for (const direction of [[], ['-R']]) {
    const listed = await apply(root, patch, '--numstat', '-z', ...direction);
    if (!listed.success) throw new IntakeError('patch_failed', 'The uncommitted changes could not be read');
    const names = changedPaths(listed.stdout);
    if (!names) throw unsaved();
    paths.push(...names);
  }
  return paths;
}
async function alreadyCarried(root: string, patch: string | null, files: Carried[]) {
  const [changes, others] = await Promise.all([
    git(root, 'diff', '--binary', '-M', 'HEAD'), git(root, 'ls-files', '--others', '--exclude-standard', '-z')]);
  if (!changes.success || !others.success || Buffer.from(changes.stdout).toString('base64') !== (patch ?? '')) return false;
  const names = others.stdout.split('\0').filter(Boolean);
  if (names.length !== files.length || !names.every(name => files.some(file => file.path === name))) return false;
  for (const file of files) {
    const target = await locate(root, file.path);
    const found = await fs.lstat(target);
    if (!found.isFile() || file.mode !== undefined && (found.mode & 0o777) !== file.mode) return false;
    if (!file.bytes.equals(await fs.readFile(target))) return false;
  }
  return true;
}
async function writeCarried(root: string, { path, bytes, mode }: Carried) {
  const target = await locate(root, path);
  await fs.mkdir(dirname(target), { recursive: true });
  await locate(root, path);
  const file = await fs.open(target, 'wx', mode ?? 0o644);
  try {
    await file.writeFile(bytes);
    if (mode !== undefined) await file.chmod(mode);
  } finally { await file.close(); }
}
async function carry(root: string, input: Input, files: Carried[], patch: string | null, undo: Undo) {
  const paths = files.map(file => file.path);
  if (patch !== null) paths.push(...await patchPaths(root, patch));
  if (!input.patch && !files.length) return saveDurably(root, paths);
  if (!await isClean(root)) {
    if (await alreadyCarried(root, input.patch, files)) return saveDurably(root, paths);
    throw dirty(`The checkout at ${root} has changes of its own; commit or stash them there first`);
  }
  for (const { path } of files) {
    if (await fs.lstat(insideRoot(root, path)).catch(() => null)) throw new IntakeError('file_exists', `${path} already exists there`);
    await locate(root, path);
  }
  const options = ['--index', '--binary', '--whitespace=nowarn'];
  if (patch !== null) {
    const check = await apply(root, patch, '--check', ...options);
    if (!check.success) throw new IntakeError('patch_failed', `The uncommitted changes do not apply there: ${check.stderr.trim()}`);
  }
  const plan = await planUndo(root, input.commit, paths, undo.current);
  if (undo.current?.kind !== 'worktree') undo.remember(plan);
  if (patch !== null) {
    const applied = await apply(root, patch, ...options);
    if (!applied.success) throw new IntakeError('patch_failed', `The uncommitted changes did not apply there: ${applied.stderr.trim()}`);
    const present: string[] = [];
    for (const name of plan.tracked) {
      const found = await inspect(insideRoot(root, name));
      if (found && !found.isDirectory()) present.push(name);
    }
    if (present.length) await required(root, '--literal-pathspecs', 'reset', 'HEAD', '--', ...present);
  }
  for (const file of files) await writeCarried(root, file);
  await saveDurably(root, new Set(paths));
}
async function fetchCommit(project: string, branch: string | null, commit: string) {
  const fetch = (...refs: string[]) => runGitCommand(project, ['fetch', '--quiet', 'origin', ...refs], { network: true });
  const all = await fetch();
  const answer = all.success && branch ? await fetch(branch) : all;
  if (await hasCommit(project, commit)) return;
  if (answer.success || all.success && /couldn't find remote ref/i.test(answer.stderr)) {
    throw new IntakeError('commit_missing', 'That commit is not on the remote yet; push it first');
  }
  const origin = await git(project, 'remote', 'get-url', 'origin');
  const identity = origin.success ? normalizeRepositoryUrl(origin.stdout.trim()) : null;
  throw new IntakeError('fetch_failed', fetchFailure(identity, answer.stderr));
}
export const prepareCheckout: typeof API.prepareCheckout = async (input, save, platform = process.platform) => {
  const bytes = input.patch ? Buffer.from(input.patch, 'base64') : null;
  const files = input.untracked.map(file => ({ ...file, bytes: Buffer.from(file.content, 'base64') }));
  accept(carryRefusal(bytes?.length ?? 0, files, platform === 'win32'));
  const project = resolve(input.directory);
  await assertRepository(project);
  await fetchCommit(project, input.branch, input.commit);
  const undo: Undo = {
    remember(next) {
      if (next.kind === 'worktree') undo.current = next;
      save?.(next);
      undo.current = next;
    },
  };
  try {
    const root = await checkoutFor(input, project, undo);
    await carry(root, input, files, bytes?.toString('utf8') ?? null, undo);
    return { directory: slashes(root) };
  } catch (error) {
    if (undo.current) {
      await restoreMoveCheckout(undo.current);
      save?.(undefined);
    }
    throw error;
  }
};

export const registerMachineIntakeRoutes: typeof API.registerMachineIntakeRoutes = (app, { express, registerProject }) => {
  app.post(`${INTAKE_ROUTE}/projects/register`, express.json({ limit: '16mb' }), async (req: Request, res: Response) => {
    const input = registration.safeParse(req.body).data;
    if (!input) return res.status(400).json({ error: 'Name the folder to add', code: 'invalid_request' });
    try {
      const path = resolve(input.directory);
      await assertRepository(path);
      const now = Date.now();
      const entry: SessionProject & { label?: string; addedAt: number; lastOpenedAt: number } = {
        id: createProjectIdFromPath(path), path, addedAt: now, lastOpenedAt: now, ...(input.label && { label: input.label }),
      };
      const project = await registerProject(async projects => projects.find(item => resolve(item.path) === path) ?? entry);
      return res.json({ project: { id: project.id, path: project.path } });
    } catch (error) {
      if (error instanceof IntakeError) return res.status(error.status).json({ error: error.message, code: error.code });
      return res.status(500).json({ error: error instanceof Error ? error.message : String(error), code: 'intake_failed' });
    }
  });
};
