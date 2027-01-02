import { runAsUserAction } from './lib/environment/refresh-scope.js';
import { isRecord, isString } from './lib/shared/guards.js';
import type { Application, Request, RequestHandler, Response } from './lib/shared/http-contracts.js';
import type { GitRouteDependencies } from '../contracts/lib/git/routes.js';
import { WorktreeCreationError } from './lib/git/worktree-creation.js';
import { DIRECTORY_UNREACHABLE } from './lib/directory-reachability/index.js';

export type Git = typeof import('./lib/git/index.js');
export type Load = () => Promise<Git>;
export type Dependencies = GitRouteDependencies;
export const text = <T>(value: T) => isString(value) ? value : undefined;
export function first<T>(value: T, preserve = false) {
  const raw = text(Array.isArray(value) ? value[0] : value);
  return (preserve ? raw : raw?.trim()) || undefined;
}
type Input = import('./lib/git/service-contracts.js').IntegratePlanInput & {
  directory?: unknown; profileId?: unknown; directories?: unknown; fields?: unknown; shas?: unknown; tempWorktreePath?: unknown;
  plan?: unknown; state?: unknown; paths?: unknown; staged?: unknown; context?: unknown; path?: unknown; patch?: unknown;
  action?: unknown; refs?: unknown; remote?: unknown; expectedHead?: unknown; onto?: unknown; branch?: unknown; branches?: unknown;
  name?: unknown; startPoint?: unknown; force?: unknown; oldName?: unknown; newName?: unknown; hash?: unknown; mode?: unknown;
  discardChanges?: unknown; deleteLocalBranch?: unknown; teardownCommand?: unknown; ref?: unknown; id?: unknown; sessionIds?: unknown;
  title?: unknown; deleteBranch?: unknown; worktreeRoot?: unknown; message?: unknown; code?: unknown; status?: unknown;
  statusCode?: unknown; applied?: unknown; stdout?: unknown; stderr?: unknown;
};
type CreationFailure = { error: string; code?: string; remoteName?: unknown };
export const fields = <T>(input: T): Input => isRecord(input) ? input : {};
export function notRepo<T>(cause: T) {
  const { message, stdout, stderr } = fields(cause);
  return [message || String(cause), stdout, stderr].some(value => isString(value) && /not a git repository/i.test(value));
}
export function unreadable<T>(cause: T) {
  const { message, code } = fields(cause);
  if (code === 'GIT_REPOSITORY_UNREADABLE' || code === DIRECTORY_UNREACHABLE) return { error: message, code: 'GIT_REPOSITORY_UNREADABLE' };
}
export const clean = (): import('./lib/git/status-batch.js').NonRepositoryStatus => ({ current: '', tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
export const emptyStatus = () => ({ isGitRepository: false, ...clean() });
class RequestFailure extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}
export function reject(message: string, status = 400, code?: string): never { throw new RequestFailure(message, status, code); }
const archiveCodes = new Map([['WORKTREE_ARCHIVE_NOT_FOUND', 404], ['WORKTREE_ARCHIVE_IN_PROGRESS', 409],
  ['WORKTREE_ARCHIVE_NOT_APPLIED', 409], ['WORKTREE_ARCHIVE_SUBMODULE', 409]]);
const pathCodes = new Map([['path_not_found', 404], ['nested_repository', 422], ['untracked_directory', 422]]);
function fail<T>(res: Response, cause: T, key: string, fallback: string) {
  const { message, code, status, statusCode, applied } = fields(cause);
  const output = { error: message || `Failed to ${fallback}` };
  if (cause instanceof RequestFailure) return res.status(cause.status).json(cause.code ? { ...output, code } : output);
  if (!(key === 'log' && code === 'revision_not_found') && !(fallback === 'delete branch' && statusCode === 400)) {
    console.error(`Failed to ${key === 'log' ? 'get log' : fallback}:`, cause);
  }
  if (cause instanceof WorktreeCreationError) {
    const body: CreationFailure = { error: cause.message, code: cause.code };
    if (key === 'worktrees' && cause.remoteName !== undefined) body.remoteName = cause.remoteName;
    return res.status(cause.status).json(body);
  }
  if (key === 'status' || key === 'check') {
    const error = unreadable(cause);
    if (error) return res.status(500).json(error);
    if (notRepo(cause)) return res.json(key === 'status' ? emptyStatus() : { isGitRepository: false });
  }
  if (['check', 'remote-url', 'current-identity', 'has-local-identity'].includes(key)) return res.status(500).json({ error: `Failed to ${fallback}` });
  if (key === 'diff' || key === 'file-diff' || key === 'diffs') {
    const mapped = key !== 'diffs' && pathCodes.get(String(code));
    if (mapped) return res.status(mapped).json({ error: message, code });
    if (notRepo(cause)) return res.status(409).json({ error: 'This directory is not a Git repository.', code: 'not_repository' });
  }
  if (key === 'change-id') {
    if (Number.isInteger(status) && Number(status) < 500) return res.status(status).json({ error: message, code });
    return res.status(500).json({ error: 'Failed to add a Change-Id', code: code ?? 'CHANGE_ID_FAILED' });
  }
  if (key === 'log' && code === 'revision_not_found') return res.status(404).json({ error: message, code });
  if (key === 'branches/rename' && statusCode === 409) return res.status(409).json({ error: message });
  if (key === 'commit-summaries') return res.status(400).json(output);
  if (key.startsWith('stash/') || fallback === 'delete branch') {
    return res.status(statusCode === 400 ? 400 : 500).json(key === 'stash/pop' ? { ...output, applied: applied === true } : output);
  }
  if (key.startsWith('worktrees/archives')) return res.status(archiveCodes.get(String(code)) ?? 500).json({ ...output, code });
  if (fallback === 'remove worktree' || key === 'worktrees/teardown') {
    return res.status(500).json({ ...output, code: code === 'WORKTREE_TEARDOWN_FAILED' ? code : undefined });
  }
  if (fallback === 'get worktrees' && code === 'CONTRIBUTOR_PROVENANCE_STORE_INVALID') {
    return res.status(500).json({ error: 'Failed to verify contributor worktree provenance', code: 'UNKNOWN' });
  }
  const httpStatus = Number.isInteger(status) ? status : 500;
  if (fallback === 'create worktree') return res.status(httpStatus).json({ ...output, code });
  const responseStatus = key === 'worktrees/title' || key === 'worktrees/pin' ? httpStatus : 500;
  return res.status(responseStatus).json(output);
}
type Run<Result> = (git: Git, directory: string, body: Input, query: Request['query'], req: Request, res: Response) => Promise<Result>;
type Flags = { user?: boolean; normalize?: boolean; fromBody?: boolean; required?: boolean };
export type Route = ReturnType<typeof createRouter>;
export function createRouter(app: Application, load: Load) {
  return <Result>(verb: 'get' | 'put' | 'post' | 'delete', key: string, fallback: string, run: Run<Result>, flags: Flags = {}) => {
    const handler: RequestHandler = async (req, res) => {
      try {
        const git = await load();
        const query = req.query;
        const body = fields(req.body);
        const directory = flags.fromBody ? text(body.directory) : flags.normalize ? first(query.directory) : text(query.directory);
        if (!directory) reject(flags.fromBody ? 'directory is required' : key === 'commit-diff' ? 'directory and hash are required' : 'directory parameter is required');
        if (flags.required && req.body == null) throw new TypeError('Request body is missing');
        const value = await run(git, directory, body, query, req, res);
        if (!res.destroyed) return res.json(value);
      } catch (cause) { return fail(res, cause, key, fallback); }
    };
    const path = `/api/git/${key}`;
    const callback: RequestHandler = flags.user ? (req, res, next) => runAsUserAction(() => handler(req, res, next)) : handler;
    if (verb === 'delete' && key === 'worktrees') app.delete([path, `${path}/checked`], callback);
    else app[verb](path, callback);
  };
}
