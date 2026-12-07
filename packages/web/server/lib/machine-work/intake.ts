import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { createWorktree, getWorktreeBootstrapStatus, getWorktrees, removeWorktree, runGitCommand, waitForActiveWorktreeBootstrap } from '../git/service.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { normalizeRepositoryUrl } from '../projects/repository-identity.js';
import type { SessionProject } from '../projects/contracts.js';
import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';

export const INTAKE_ROUTE = '/api/openchamber/node';
export const MAX_CARRIED_FILE_BYTES = 1024 * 1024;
export const MAX_CARRIED_TOTAL_BYTES = 8 * 1024 * 1024;

const registerSchema = z.object({ directory: z.string().min(1).max(4096), label: z.string().trim().max(200).optional() });
const fileSchema = z.object({ path: z.string().min(1).max(1024), content: z.string(), mode: z.number().int().min(0).max(0o777).optional() });
export const moveFilesSchema = z.array(fileSchema).max(500);
const filesSchema = z.object({ directory: z.string().min(1).max(4096), files: z.array(fileSchema).max(500) });
export const prepareSchema = z.object({
  directory: z.string().min(1).max(4096),
  branch: z.string().trim().min(1).max(250).nullable(),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  patch: z.string().nullable(),
  untracked: moveFilesSchema,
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

export const writeCarriedFiles = async (root: string, files: z.infer<typeof fileSchema>[]) => {
  let total = 0;
  const decoded = files.map((file) => {
    const bytes = Buffer.from(file.content, 'base64');
    if (bytes.length > MAX_CARRIED_FILE_BYTES) throw new IntakeError('file_too_large', `${file.path} is larger than 1 MB`, 413);
    total += bytes.length;
    return { target: insideRoot(root, file.path), relative: file.path.replace(/\\/g, '/'), bytes, mode: file.mode ?? 0o600 };
  });
  if (total > MAX_CARRIED_TOTAL_BYTES) throw new IntakeError('files_too_large', 'The files add up to more than 8 MB', 413);
  for (const file of decoded) {
    const tracked = await git(root, ['ls-files', '--error-unmatch', '--', file.relative]);
    if (tracked.success) throw new IntakeError('file_tracked', `${file.relative} is part of the repository there; it is not replaced`);
    const ignored = await git(root, ['check-ignore', '-q', '--no-index', '--', file.relative]);
    if (!ignored.success) throw new IntakeError('file_not_ignored', `${file.relative} is not ignored by git there, so it would show up as a change`);
  }
  for (const file of decoded) {
    await assertRealPathInside(root, file.target, file.relative);
    await fs.mkdir(path.dirname(file.target), { recursive: true });
    await assertRealPathInside(root, file.target, file.relative);
    const existing = await fs.lstat(file.target).catch(() => null);
    if (existing?.isSymbolicLink()) throw new IntakeError('invalid_path', `${file.relative} is a link there; it is not replaced`);
    const temporary = `${file.target}.openchamber-${process.pid}-${Date.now()}.tmp`;
    await fs.writeFile(temporary, file.bytes, { mode: file.mode });
    await fs.chmod(temporary, file.mode);
    await fs.rename(temporary, file.target);
  }
  return decoded.length;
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
    kind: z.literal('worktree'), project: z.string(), directory: z.string(), createdBranch: z.string().optional(),
    rewind: z.object({ branch: z.string(), head: z.string(), appliedHead: z.string() }).optional(),
  }),
  z.object({
    kind: z.literal('checkout'), directory: z.string(), head: z.string(), appliedHead: z.string(),
    tracked: z.array(z.string()), added: z.array(z.string()), newDirectories: z.array(z.string()),
  }),
]);
export type CheckoutRollback = z.infer<typeof checkoutRollbackSchema>;
type ExistingCheckoutRollback = Extract<CheckoutRollback, { kind: 'checkout' }>;

export async function restoreMoveCheckout(rollback: CheckoutRollback) {
  const { directory } = rollback;
  if (rollback.kind === 'worktree') {
    const removal: Parameters<typeof removeWorktree>[1] = { directory };
    if (rollback.createdBranch !== undefined) {
      removal.deleteLocalBranch = true;
      removal.createdBranch = rollback.createdBranch;
    }
    await removeWorktree(rollback.project, removal);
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
  const fetched = await git(project, ['fetch', '--quiet', 'origin']);
  const branchFetched = input.branch && fetched.success ? await git(project, ['fetch', '--quiet', 'origin', input.branch]) : null;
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
  const branch = input.branch;
  let directory: string | null = null;
  if (branch) {
    const holder = (await getWorktrees(project)).find((entry) => entry.branch === branch || entry.branch === `refs/heads/${branch}`);
    if (holder?.path) {
      directory = holder.path;
      await bringTo(directory, input.commit, branch, (head) =>
        remember({ kind: 'checkout', directory: holder.path, head, appliedHead: input.commit, tracked: [], added: [], newDirectories: [] }));
    } else {
      const local = await git(project, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
      if (local.success && !await isAncestor(project, local.stdout.trim(), input.commit)) {
        throw new IntakeError('branch_diverged', `${branch} there went another way than this commit; it is left as it is`);
      }
      const created = local.success
        ? await createWorktree(project, { mode: 'existing', existingBranch: branch, branchName: branch, worktreeName: branch })
        : await createWorktree(project, { mode: 'new', branchName: branch, worktreeName: branch, startRef: input.commit });
      const createdRollback: CheckoutRollback = { kind: 'worktree', project, directory: created.path };
      if (!local.success) createdRollback.createdBranch = branch;
      remember(createdRollback);
      directory = await createdCheckout(created);
      await bringTo(directory, input.commit, branch, (head) =>
        remember({ kind: 'worktree', project, directory: created.path, rewind: { branch, head, appliedHead: input.commit } }));
    }
  } else {
    const branchName = `moved-${input.commit.slice(0, 8)}`;
    const created = await createWorktree(project, { mode: 'new', branchName, worktreeName: branchName, startRef: input.commit });
    remember({ kind: 'worktree', project, directory: created.path, createdBranch: branchName });
    directory = await createdCheckout(created);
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

export function registerMachineIntakeRoutes(app: Application, { express, registerProject, readProjects }: {
  express: ExpressFactory;
  registerProject: (resolve: (projects: SessionProject[]) => Promise<SessionProject>) => Promise<SessionProject>;
  readProjects: () => Promise<{ path: string }[]>;
}) {
  const json = express.json({ limit: '16mb' });
  const projectOf = async (directory: string) => {
    const resolved = path.resolve(directory);
    const projects = await readProjects();
    const owner = projects.find((project) => {
      const relative = path.relative(path.resolve(project.path), resolved);
      return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
    });
    if (!owner) throw new IntakeError('not_a_project', `${directory} is not inside a project there`, 404);
    return resolved;
  };

  app.post(`${INTAKE_ROUTE}/projects/register`, json, intakeRoute(registerSchema, 'Name the folder to add', async (input) => {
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

  app.post(`${INTAKE_ROUTE}/projects/files`, json, intakeRoute(filesSchema, 'Name the project and the files', async (input) => {
    const root = await projectOf(input.directory);
    return { written: await writeCarriedFiles(root, input.files) };
  }));

}
