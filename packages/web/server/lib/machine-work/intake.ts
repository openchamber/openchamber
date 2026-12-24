import crypto from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { cleanBranchName } from '../git/existing-branch-refs.js';
import { createWorktree, getWorktreeBootstrapStatus, getWorktrees, isBranchKeptOnWorktreeRemoval, removeWorktree, runGitCommand, waitForActiveWorktreeBootstrap } from '../git/service.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { normalizeRepositoryUrl } from '../projects/repository-identity.js';
import type { SessionProject } from '../projects/contracts.js';
import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';

export const INTAKE_ROUTE = '/api/openchamber/node';
export const MAX_CARRIED_FILE_BYTES = 1024 * 1024;
export const MAX_CARRIED_TOTAL_BYTES = 8 * 1024 * 1024;
const MAX_BRANCH_PREFIX_LENGTH = 200;
const MAX_BRANCH_ALLOCATION_ATTEMPTS = 64;

const registerSchema = z.object({ directory: z.string().min(1).max(4096), label: z.string().trim().max(200).optional() });
const fileSchema = z.object({ path: z.string().min(1).max(1024), content: z.string(), mode: z.number().int().min(0).max(0o777).optional() });
export const moveFilesSchema = z.array(fileSchema).max(500);
export const moveDestinationSchema = z.enum(['existing', 'worktree']);
export type MoveDestination = z.infer<typeof moveDestinationSchema>;
export const moveCheckoutHolderSchema = z.object({
  directory: z.string(),
  dirty: z.boolean(),
  headMatchesCommit: z.boolean(),
  diverged: z.boolean(),
});
const moveCheckoutInspectionSchema = z.object({
  holder: moveCheckoutHolderSchema.nullable(),
  branchDiverged: z.boolean(),
  branchClash: z.boolean(),
});
type MoveCheckoutInspection = z.infer<typeof moveCheckoutInspectionSchema>;
export const prepareSchema = z.object({
  directory: z.string().min(1).max(4096),
  branch: z.string().trim().min(1).max(250).nullable(),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  patch: z.string().nullable(),
  untracked: moveFilesSchema,
  destination: moveDestinationSchema.optional(),
});

export class IntakeError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 409) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const insideRoot = (root: string, relative: string) => {
  const normalized = relative.replace(/\\/g, '/');
  if (path.isAbsolute(normalized) || /^[A-Za-z]:/.test(normalized)) throw new IntakeError('invalid_path', `${relative} is not a path inside the project`, 400);
  const target = path.resolve(root, normalized);
  const inside = path.relative(root, target);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) throw new IntakeError('invalid_path', `${relative} is not a path inside the project`, 400);
  if (inside.split(path.sep).includes('.git')) throw new IntakeError('invalid_path', `${relative} is inside .git`, 400);
  return target;
};

const nearestExisting = async (directory: string): Promise<string> => {
  const real = await fs.realpath(directory).catch(() => null);
  if (real) return real;
  const parent = path.dirname(directory);
  return parent === directory ? directory : nearestExisting(parent);
};

const statIfPresent = (target: string) => fs.lstat(target).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
  throw error;
});

const assertRealPathInside = async (root: string, target: string, relative: string) => {
  const [realRoot, realParent] = await Promise.all([fs.realpath(root), nearestExisting(path.dirname(target))]);
  const inside = path.relative(realRoot, realParent);
  if (inside.startsWith('..') || path.isAbsolute(inside)) throw new IntakeError('invalid_path', `${relative} leads out of the project through a link there`);
};

const git = async (cwd: string, args: string[], input?: string) => {
  const result = await runGitCommand(cwd, args, input === undefined ? {} : { input });
  return result;
};

const isGitRoot = async (directory: string) => {
  const top = await git(directory, ['rev-parse', '--show-toplevel']);
  return top.success && path.resolve(top.stdout.trim()) === path.resolve(directory);
};

const headOf = async (directory: string) => {
  const head = await git(directory, ['rev-parse', 'HEAD']);
  return head.success ? head.stdout.trim() : null;
};

const isClean = async (directory: string) => {
  const status = await git(directory, ['status', '--porcelain']);
  return status.success && status.stdout.trim() === '';
};

const isAncestor = async (directory: string, ancestor: string, descendant: string) => (
  (await git(directory, ['merge-base', '--is-ancestor', ancestor, descendant])).success
);

const worktreeHolderOf = async (project: string, branch: string) => (
  (await getWorktrees(project)).find((entry) => entry.branch === branch || entry.branch === `refs/heads/${branch}`) ?? null
);

export const inspectMoveCheckout = async (directory: string, branch: string | null, commit: string): Promise<MoveCheckoutInspection> => {
  if (!branch) return { holder: null, branchDiverged: false, branchClash: false };
  const project = path.resolve(directory);
  const [holder, hasCommit] = await Promise.all([
    worktreeHolderOf(project, branch).catch(() => null),
    git(project, ['cat-file', '-e', `${commit}^{commit}`]).then((result) => result.success).catch(() => false),
  ]);
  if (holder?.path) {
    const [head, clean] = await Promise.all([headOf(holder.path), isClean(holder.path)]);
    const headMatchesCommit = head === commit;
    const diverged = !headMatchesCommit && hasCommit && (!head || !await isAncestor(holder.path, head, commit));
    return {
      holder: {
        directory: holder.path.replace(/\\/g, '/'),
        dirty: !clean,
        headMatchesCommit,
        diverged,
      },
      branchDiverged: false,
      branchClash: false,
    };
  }
  const local = await git(project, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
  const branchDiverged = local.success && hasCommit && !await isAncestor(project, local.stdout.trim(), commit);
  const branchClash = !local.success && await branchRefClashes(project, branch, new Set());
  return { holder: null, branchDiverged, branchClash };
};

const branchRefClashes = async (project: string, candidate: string, activeBranches: ReadonlySet<string>) => {
  if (activeBranches.has(candidate)) return true;
  if (!(await git(project, ['check-ref-format', '--branch', candidate])).success) return true;
  const segments = candidate.split('/').filter(Boolean);
  if (segments.length === 0) return true;
  const refs = segments.map((_, index) => `refs/heads/${segments.slice(0, index + 1).join('/')}`);
  const target = refs[refs.length - 1];
  const listed = await git(project, ['for-each-ref', '--format=%(refname)', ...refs]);
  if (!listed.success) throw new IntakeError('worktree_failed', 'Could not inspect destination branches');
  const existing = listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return existing.some((ref) => refs.includes(ref) || ref.startsWith(`${target}/`));
};

const sanitizeBranchPrefix = (branch: string, flattenSlashes: boolean) => {
  let cleaned = branch.trim().replace(/^\/+|\/+$/g, '');
  while (cleaned) {
    const next = cleanBranchName(cleaned).replace(/^\/+|\/+$/g, '');
    if (next === cleaned) break;
    cleaned = next;
  }
  const normalized = flattenSlashes ? cleaned.replace(/\/+/g, '-') : cleaned;
  return normalized.slice(0, MAX_BRANCH_PREFIX_LENGTH).replace(/[/. -]+$/g, '');
};

const allocateMovedBranch = async (project: string, branch: string | null, commit: string) => {
  const shortCommit = commit.slice(0, 8);
  const worktrees = await getWorktrees(project);
  const activeBranches = new Set(worktrees.flatMap((entry) => {
    const name = (entry.branch || '').replace(/^refs\/heads\//, '').trim();
    return name ? [name] : [];
  }));
  const bases: string[] = [];
  if (branch) {
    const direct = sanitizeBranchPrefix(branch, false);
    if (direct) bases.push(`${direct}-moved-${shortCommit}`);
    const flattened = sanitizeBranchPrefix(branch, true);
    if (flattened && flattened !== direct) bases.push(`${flattened}-moved-${shortCommit}`);
  }
  bases.push(`moved-${shortCommit}`);

  for (const base of bases) {
    for (let attempt = 0; attempt < MAX_BRANCH_ALLOCATION_ATTEMPTS; attempt += 1) {
      const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`;
      if (!await branchRefClashes(project, candidate, activeBranches)) return candidate;
    }
  }
  const fallback = `moved-${shortCommit}-${crypto.randomBytes(4).toString('hex')}`;
  if (!await branchRefClashes(project, fallback, activeBranches)) return fallback;
  throw new IntakeError('worktree_failed', 'Could not allocate a unique branch name for the new worktree');
};

const bringTo = async (directory: string, commit: string, branch: string, beforeMerge: (head: string) => void) => {
  const head = await headOf(directory);
  if (head === commit) return;
  if (!await isClean(directory)) throw new IntakeError('checkout_dirty', `${branch} is checked out at ${directory} with changes of its own; commit or stash them there first`);
  if (!head || !await isAncestor(directory, head, commit)) throw new IntakeError('branch_diverged', `${branch} at ${directory} went another way than this commit; it is left as it is`);
  beforeMerge(head);
  const merged = await git(directory, ['merge', '--ff-only', '--no-overwrite-ignore', commit]);
  if (!merged.success) throw new IntakeError('branch_diverged', merged.stderr.trim() || `${branch} could not move to the commit`);
};

const createdCheckout = async (created: { path: string }) => {
  await waitForActiveWorktreeBootstrap(created.path);
  const status = await getWorktreeBootstrapStatus(created.path);
  if (status.status === 'failed') throw new IntakeError('worktree_failed', `The worktree there could not be prepared${status.error ? `: ${status.error}` : ''}`);
  return created.path;
};

const fetchFailureText = async (project: string, stderr: string) => {
  const origin = await git(project, ['remote', 'get-url', 'origin']);
  const identity = origin.success ? normalizeRepositoryUrl(origin.stdout.trim()) : null;
  const host = identity?.split('/')[0]?.split(':')[0] ?? 'the remote';
  const reason = stderr.trim().split('\n').filter(Boolean).pop() ?? '';
  return `The machine could not fetch from ${host}${reason ? `: ${reason}` : ''}. Sign in to ${host} on that machine, or add its key there.`;
};

const checkoutNotDurable = () => new IntakeError('import_failed', 'The destination could not save the working changes durably', 503);

export const checkoutRollbackSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('worktree'), project: z.string(), directory: z.string(), createdBranch: z.string().optional(), createdTip: z.string().optional(),
    rewind: z.object({ branch: z.string(), head: z.string(), appliedHead: z.string() }).optional(),
  }),
  z.object({
    kind: z.literal('checkout'), directory: z.string(), head: z.string(), appliedHead: z.string(),
    tracked: z.array(z.string()), added: z.array(z.string()), newDirectories: z.array(z.string()),
  }),
]);
export type CheckoutRollback = z.infer<typeof checkoutRollbackSchema>;
type ExistingCheckoutRollback = Extract<CheckoutRollback, { kind: 'checkout' }>;

const deleteCreatedBranch = async (project: string, branch: string, createdTip: string | undefined) => {
  const ref = `refs/heads/${branch}`;
  const tip = async () => {
    const found = await git(project, ['for-each-ref', '--format=%(refname) %(objectname)', ref]);
    if (!found.success) throw checkoutNotDurable();
    return found.stdout.split('\n').find((line) => line.startsWith(`${ref} `))?.slice(ref.length + 1).trim();
  };
  const current = await tip();
  if (!createdTip || (current && current !== createdTip)) return;
  if (current) {
    if (await isBranchKeptOnWorktreeRemoval(project, branch)) return;
    const deleted = await git(project, ['update-ref', '--no-deref', '-d', ref, createdTip]);
    if (!deleted.success) {
      if (await tip() === createdTip) throw checkoutNotDurable();
      return;
    }
  }
  if (await worktreeHolderOf(project, branch)) {
    const restored = await git(project, ['update-ref', '--no-deref', ref, createdTip, '0'.repeat(createdTip.length)]);
    if (!restored.success && !await tip()) throw checkoutNotDurable();
    return;
  }
  await git(project, ['config', '--remove-section', `branch.${branch}`]);
};

export async function restoreMoveCheckout(rollback: CheckoutRollback) {
  const { directory } = rollback;
  if (rollback.kind === 'worktree') {
    await removeWorktree(rollback.project, { directory });
    if (rollback.createdBranch !== undefined) await deleteCreatedBranch(rollback.project, rollback.createdBranch, rollback.createdTip);
    if (rollback.rewind) {
      const { branch, head, appliedHead } = rollback.rewind;
      const ref = `refs/heads/${branch}`;
      const current = await git(rollback.project, ['rev-parse', '--verify', ref]);
      if (current.stdout.trim() !== head && !(await git(rollback.project, ['update-ref', ref, head, appliedHead])).success) {
        throw new IntakeError('checkout_dirty', 'The destination branch changed during the move');
      }
    }
    return;
  }
  const head = await headOf(directory);
  if (head !== rollback.appliedHead && head !== rollback.head) throw new IntakeError('checkout_dirty', 'The destination branch changed during the move');
  if (head === rollback.head && rollback.head !== rollback.appliedHead) return;
  for (const relative of rollback.added) {
    const target = insideRoot(directory, relative);
    await assertRealPathInside(directory, target, relative);
    const stats = await statIfPresent(target);
    if (stats && !stats.isDirectory()) await fs.unlink(target);
  }
  for (const relative of rollback.newDirectories) {
    const target = insideRoot(directory, relative);
    await assertRealPathInside(directory, target, relative);
    const stats = await statIfPresent(target);
    if (stats?.isDirectory()) await fs.rmdir(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOTEMPTY' && error.code !== 'ENOENT') throw error;
    });
  }
  const paths = [...rollback.tracked, ...rollback.added];
  if (paths.length && !(await git(directory, ['--literal-pathspecs', 'reset', 'HEAD', '--', ...paths])).success) throw checkoutNotDurable();
  if (rollback.tracked.length && !(await git(directory, ['--literal-pathspecs', 'restore', '--worktree', '--', ...rollback.tracked])).success) throw checkoutNotDurable();
  if (head !== rollback.head && !(await git(directory, ['reset', '--keep', rollback.head])).success) throw checkoutNotDurable();
}

async function planExistingCheckoutRollback(directory: string, commit: string, paths: string[], previous: ExistingCheckoutRollback | undefined): Promise<ExistingCheckoutRollback> {
  const index = await git(directory, ['ls-files', '-z']);
  if (!index.success) throw checkoutNotDurable();
  const inIndex = new Set(index.stdout.split('\0'));
  const tracked: string[] = [];
  const added: string[] = [];
  const newDirectories = new Set<string>();
  for (const relative of new Set(paths)) {
    const target = insideRoot(directory, relative);
    await assertRealPathInside(directory, target, relative);
    if (inIndex.has(relative)) tracked.push(relative);
    else {
      const stats = await statIfPresent(target);
      if (stats && !stats.isDirectory()) throw new IntakeError('file_exists', `${relative} already exists there`);
      added.push(relative);
    }
    for (let parent = path.dirname(target); parent !== directory; parent = path.dirname(parent)) {
      if ((await statIfPresent(parent))?.isDirectory()) break;
      newDirectories.add(path.relative(directory, parent));
    }
  }
  return { kind: 'checkout', directory, head: previous?.head ?? commit, appliedHead: commit, tracked, added,
    newDirectories: [...newDirectories].sort((a, b) => b.length - a.length) };
}

async function syncCarriedChanges(directory: string, paths: string[]) {
  const directories = new Set<string>();
  const sync = async (target: string, flags: number) => {
    const file = await fs.open(target, flags);
    try { await file.sync(); } finally { await file.close(); }
  };
  try {
    for (const relative of paths) {
      const target = insideRoot(directory, relative);
      await assertRealPathInside(directory, target, relative);
      const stats = await statIfPresent(target);
      if (stats?.isFile()) await sync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
      let parent = path.dirname(target);
      while (!(await statIfPresent(parent))?.isDirectory()) parent = path.dirname(parent);
      parent = await fs.realpath(parent);
      while (!directories.has(parent)) {
        directories.add(parent);
        const next = path.dirname(parent);
        if (next === parent) break;
        parent = next;
      }
    }
    for (const parent of [...directories].sort((a, b) => b.length - a.length)) {
      await sync(parent, constants.O_RDONLY | constants.O_DIRECTORY);
    }
  } catch {
    throw checkoutNotDurable();
  }
}

export const prepareCheckout = async (input: z.infer<typeof prepareSchema>, saveRollback?: (rollback: CheckoutRollback | undefined) => void, platform = process.platform) => {
  const patch = input.patch ? Buffer.from(input.patch, 'base64') : null;
  const files = input.untracked.map((file) => ({ ...file, bytes: Buffer.from(file.content, 'base64') }));
  let bytes = patch?.length ?? 0;
  for (const file of files) {
    if (file.bytes.length > MAX_CARRIED_FILE_BYTES) throw new IntakeError('file_too_large', `${file.path} is larger than 1 MB`, 413);
    bytes += file.bytes.length;
  }
  if (bytes > MAX_CARRIED_TOTAL_BYTES) throw new IntakeError('files_too_large', 'The uncommitted changes add up to more than 8 MB', 413);
  if (platform === 'win32' && (Boolean(patch?.length) || files.length > 0)) {
    throw new IntakeError('import_failed', 'Commit the working changes before moving this session to Windows', 409);
  }
  const project = path.resolve(input.directory);
  if (!await isGitRoot(project)) throw new IntakeError('not_a_repository', `${project} is not a repository root there`, 400);
  const fetched = await runGitCommand(project, ['fetch', '--quiet', 'origin'], { network: true });
  const branchFetched = input.branch && fetched.success ? await runGitCommand(project, ['fetch', '--quiet', 'origin', input.branch], { network: true }) : null;
  const failedFetch = !fetched.success ? fetched : branchFetched && !branchFetched.success && !/couldn't find remote ref/i.test(branchFetched.stderr) ? branchFetched : null;
  if (!(await git(project, ['cat-file', '-e', `${input.commit}^{commit}`])).success) {
    if (failedFetch) throw new IntakeError('fetch_failed', await fetchFailureText(project, failedFetch.stderr));
    throw new IntakeError('commit_missing', 'That commit is not on the remote yet; push it first');
  }
  let rollback: CheckoutRollback | undefined;
  const remember = (next: CheckoutRollback) => {
    if (next.kind === 'worktree') rollback = next;
    saveRollback?.(next);
    rollback = next;
  };
  try {
    return await prepareMoveCheckout(input, project, patch, files, remember, () => rollback);
  } catch (error) {
    if (rollback) {
      await restoreMoveCheckout(rollback);
      saveRollback?.(undefined);
    }
    throw error;
  }
};

type CarryFile = z.infer<typeof fileSchema> & { bytes: Buffer };

async function prepareMoveCheckout(input: z.infer<typeof prepareSchema>, project: string, patch: Buffer | null, files: CarryFile[],
  remember: (rollback: CheckoutRollback) => void, getRollback: () => CheckoutRollback | undefined) {
  const destination = input.destination ?? 'existing';
  const branch = input.branch;
  const createDerivedWorktree = async (sourceBranch: string | null) => {
    const branchName = await allocateMovedBranch(project, sourceBranch, input.commit);
    const created = await createWorktree(project, { mode: 'new', branchName, worktreeName: branchName, startRef: input.commit, setUpstream: false });
    remember({ kind: 'worktree', project, directory: created.path, createdBranch: created.branch || branchName, createdTip: input.commit });
    return createdCheckout(created);
  };
  let directory: string | null = null;
  if (branch && destination === 'existing') {
    const holder = await worktreeHolderOf(project, branch);
    if (holder?.path) {
      directory = holder.path;
      await bringTo(directory, input.commit, branch, (head) =>
        remember({ kind: 'checkout', directory: holder.path, head, appliedHead: input.commit, tracked: [], added: [], newDirectories: [] }));
    } else {
      const local = await git(project, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
      if (local.success && !await isAncestor(project, local.stdout.trim(), input.commit)) {
        throw new IntakeError('branch_diverged', `${branch} there went another way than this commit; it is left as it is`);
      }
      if (!local.success && await branchRefClashes(project, branch, new Set())) {
        throw new IntakeError('branch_name_conflict', `${branch} conflicts with another branch name there`);
      }
      const created = local.success
        ? await createWorktree(project, { mode: 'existing', existingBranch: branch, branchName: branch, worktreeName: branch })
        : await createWorktree(project, { mode: 'new', branchName: branch, worktreeName: branch, startRef: input.commit });
      const createdRollback: CheckoutRollback = { kind: 'worktree', project, directory: created.path };
      if (!local.success) {
        createdRollback.createdBranch = created.branch || branch;
        createdRollback.createdTip = input.commit;
      }
      remember(createdRollback);
      directory = await createdCheckout(created);
      await bringTo(directory, input.commit, branch, (head) =>
        remember({ kind: 'worktree', project, directory: created.path, rewind: { branch, head, appliedHead: input.commit } }));
    }
  } else {
    directory = await createDerivedWorktree(branch);
  }
  const carriesWork = Boolean(input.patch) || input.untracked.length > 0;
  const changedPaths = files.map(({ path }) => path);
  if (patch) {
    for (const direction of [[], ['-R']]) {
      const stats = await git(directory, ['apply', '--numstat', '-z', ...direction, '-'], patch.toString('utf8'));
      if (!stats.success) throw new IntakeError('patch_failed', 'The uncommitted changes could not be read');
      for (const line of stats.stdout.split('\0').filter(Boolean)) {
        const changed = /^\S+\t\S+\t([\s\S]+)$/.exec(line)?.[1];
        if (!changed || changed.includes('\\')) throw checkoutNotDurable();
        changedPaths.push(changed);
      }
    }
  }
  if (carriesWork && !await isClean(directory)) {
    const patch = await git(directory, ['diff', '--binary', '-M', 'HEAD']);
    const untracked = await git(directory, ['ls-files', '--others', '--exclude-standard', '-z']);
    const names = untracked.stdout.split('\0').filter(Boolean);
    if (patch.success && untracked.success && Buffer.from(patch.stdout).toString('base64') === (input.patch ?? '')
      && names.length === input.untracked.length && names.every((name) => input.untracked.some((file) => file.path === name))) {
      const matches = await Promise.all(files.map(async (file) => {
        const target = insideRoot(directory, file.path);
        await assertRealPathInside(directory, target, file.path);
        const stats = await fs.lstat(target);
        return stats.isFile() && (file.mode === undefined || (stats.mode & 0o777) === file.mode)
          && (await fs.readFile(target)).equals(file.bytes);
      }));
      if (matches.every(Boolean)) {
        await syncCarriedChanges(directory, changedPaths);
        return { directory: directory.replace(/\\/g, '/') };
      }
    }
    throw new IntakeError('checkout_dirty', `The checkout at ${directory} has changes of its own; commit or stash them there first`);
  }
  for (const file of input.untracked) {
    const target = insideRoot(directory, file.path);
    if (await fs.lstat(target).catch(() => null)) throw new IntakeError('file_exists', `${file.path} already exists there`);
    await assertRealPathInside(directory, target, file.path);
  }
  if (patch) {
    const check = await git(directory, ['apply', '--check', '--index', '--binary', '--whitespace=nowarn', '-'], patch.toString('utf8'));
    if (!check.success) throw new IntakeError('patch_failed', `The uncommitted changes do not apply there: ${check.stderr.trim()}`);
  }
  const rollback = getRollback();
  const changes = carriesWork
    ? await planExistingCheckoutRollback(directory, input.commit, changedPaths, rollback?.kind === 'checkout' ? rollback : undefined)
    : null;
  if (changes && rollback?.kind !== 'worktree') {
    remember(changes);
  }
  if (patch) {
    const applied = await git(directory, ['apply', '--index', '--binary', '--whitespace=nowarn', '-'], patch.toString('utf8'));
    if (!applied.success) throw new IntakeError('patch_failed', `The uncommitted changes did not apply there: ${applied.stderr.trim()}`);
    const updated = [];
    for (const relative of changes?.tracked ?? []) {
      const stats = await statIfPresent(insideRoot(directory, relative));
      if (stats && !stats.isDirectory()) updated.push(relative);
    }
    if (updated.length && !(await git(directory, ['--literal-pathspecs', 'reset', 'HEAD', '--', ...updated])).success) throw checkoutNotDurable();
  }
  for (const file of files) {
    const target = insideRoot(directory, file.path);
    await assertRealPathInside(directory, target, file.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await assertRealPathInside(directory, target, file.path);
    const handle = await fs.open(target, 'wx', file.mode ?? 0o644);
    try {
      await handle.writeFile(file.bytes);
      if (file.mode !== undefined) await handle.chmod(file.mode);
    } finally {
      await handle.close();
    }
  }
  await syncCarriedChanges(directory, [...new Set(changedPaths)]);
  return { directory: directory.replace(/\\/g, '/') };
}

const intakeRoute = <Input,>(schema: z.ZodType<Input>, invalid: string, run: (input: Input) => Promise<object>) => async (req: Request, res: Response) => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: invalid, code: 'invalid_request' });
  try {
    return res.json(await run(parsed.data));
  } catch (error) {
    if (error instanceof IntakeError) return res.status(error.status).json({ error: error.message, code: error.code });
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error), code: 'intake_failed' });
  }
};

export function registerMachineIntakeRoutes(app: Application, { express, registerProject }: {
  express: ExpressFactory;
  registerProject: (resolve: (projects: SessionProject[]) => Promise<SessionProject>) => Promise<SessionProject>;
}) {
  app.post(`${INTAKE_ROUTE}/projects/register`, express.json({ limit: '16mb' }), intakeRoute(registerSchema, 'Name the folder to add', async (input) => {
    const directory = path.resolve(input.directory);
    if (!await isGitRoot(directory)) throw new IntakeError('not_a_repository', `${directory} is not a repository root there`, 400);
    const now = Date.now();
    const entry: SessionProject & { label?: string; addedAt: number; lastOpenedAt: number } = {
      id: createProjectIdFromPath(directory), path: directory, addedAt: now, lastOpenedAt: now,
    };
    if (input.label) entry.label = input.label;
    const project = await registerProject(async (projects) => projects.find((candidate) => path.resolve(candidate.path) === directory) ?? entry);
    return { project: { id: project.id, path: project.path } };
  }));
}
