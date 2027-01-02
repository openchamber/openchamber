import { createRouter, emptyStatus, fields, first, clean, notRepo, reject, text, unreadable, type Git } from '../../git-http.js';
import { createWorktreeInstanceDisposer, treeServices } from '../../git-worktree-routes.js';
import { networkRoutes } from '../../git-network-routes.js';
import { isPlainObject, isString } from '../shared/guards.js';
import { parsePublicGitIdentityProfile, toPublicGitIdentityProfile } from './identity-storage.js';
import { whileReachable } from '../directory-reachability/while-reachable.js';
import { runAsUserAction } from '../environment/refresh-scope.js';
import { isDiskPathRemoteUrl, redactRemoteUrl } from '../source-control/url-redaction.js';
import { registerGitStatusBatchRoute } from './status-batch.js';
import { registerGitRangeRoutes } from './range-routes.js';
import { registerGitIndexWriteRoutes } from './index-write-routes.js';
import { readProjects } from './project-batch.js';
export { createWorktreeInstanceDisposer };
export type { GitRouteDependencies } from '../../../contracts/lib/git/routes.js';
type Register = typeof import('../../../contracts/lib/git/routes.js').registerGitRoutes;
type Project = { directory: string; isGitRepository: boolean; status?: Awaited<ReturnType<Git['getStatus']>> | ReturnType<typeof emptyStatus> | null;
  root?: string | null; errors?: string[] };
type Integrate = (git: Git, body: ReturnType<typeof fields>) => Promise<object | boolean | string | null | void>;
const probe = { failOnGitError: true };
const normalized = { normalize: true };
const user = { user: true };
const required = { required: true };
const edit = { ...required, ...user };
const hashPattern = /^[0-9a-fA-F]{7,64}$/;
function commit<T>(value: T) {
  if (!isString(value) || !hashPattern.test(value)) reject('Invalid commit hash');
  return value;
}
const summary = (identity: { userName?: string | null; userEmail?: string | null } | null) =>
  identity && { userName: identity.userName ?? null, userEmail: identity.userEmail ?? null };
export const registerGitRoutes: Register = (app, options = {}) => {
  let loaded: Promise<Git> | undefined;
  const load = () => loaded ??= import('./index.js').then(git => {
    if (options.emitWorktreeChanged) git.subscribeWorktreeTopologyChanges(options.emitWorktreeChanged);
    return git;
  });
  const route = createRouter(app, load);
  const refuse = networkRoutes(app, options, load);
  const trees = treeServices(options, load);
  let backfilled = false;
  app.get('/api/git/identities', async (_, res) => {
    try {
      const git = await load();
      if (!backfilled && options.backfillIdentities) {
        backfilled = true;
        await options.backfillIdentities();
      }
      const profiles = git.getProfiles();
      res.set('Cache-Control', 'no-store');
      res.json(profiles.map(toPublicGitIdentityProfile));
    } catch { console.error('Failed to list git identity profiles'); res.status(500).json({ error: 'Failed to list git identity profiles' }); }
  });
  for (const verb of ['post', 'put', 'delete'] as const) {
    app[verb]<unknown, { id: string }>(verb === 'post' ? '/api/git/identities' : '/api/git/identities/:id', async (req, res) => {
      try {
        const git = await load();
        if (verb === 'delete') {
          git.deleteProfile(req.params.id);
          return res.json({ success: true });
        }
        const profile = verb === 'post' ? git.createProfile(parsePublicGitIdentityProfile(req.body)) :
          git.updateProfile(req.params.id, parsePublicGitIdentityProfile(req.body, req.params.id));
        return res.json(toPublicGitIdentityProfile(profile));
      } catch {
        const action = { post: 'create', put: 'update', delete: 'delete' }[verb];
        console.error(`Failed to ${action} git identity profile`);
        return res.status(400).json({ error: `Failed to ${action} git identity profile` });
      }
    });
  }
  app.get('/api/git/global-identity', async (_, res) => {
    try { res.json(summary(await (await load()).getGlobalIdentity())); }
    catch { res.status(500).json({ error: 'Failed to get global git identity' }); }
  });
  route('get', 'check', 'check git repository', async (git, dir) => ({ isGitRepository: await git.isGitRepository(dir, probe) }), normalized);
  for (const key of ['projects', 'project-worktrees']) {
    app.post(`/api/git/${key}`, async (req, res) => {
      const git = await load();
      const input = fields(req.body);
      const values: unknown[] = isPlainObject(req.body) && Array.isArray(input.directories) ? input.directories : [];
      const directories = [...new Set(values.map(value => first(value)).filter(isString))];
      if (!directories.length) return res.status(400).json({ error: 'directories array is required' });
      if (directories.length > 200) return res.status(400).json({ error: 'At most 200 directories may be read at once' });
      const worktrees = key === 'project-worktrees';
      const failed = (directory: string, error: string) => worktrees ? { directory, worktrees: null, errors: ['worktrees'] } : { directory, error };
      const wanted = new Set(Array.isArray(input.fields) ? input.fields : []);
      const projects = await readProjects<object>(directories, async directory => {
        if (worktrees) return { directory, worktrees: await trees.list(git, directory) };
        let isGitRepository = false;
        try { isGitRepository = await git.isGitRepository(directory, probe); }
        catch (cause) {
          const error = unreadable(cause);
          if (error) return { directory, ...error };
          if (!notRepo(cause)) return failed(directory, 'Failed to read project repository');
        }
        const entry: Project = { directory, isGitRepository };
        const errors: string[] = [];
        await Promise.all((['status', 'root'] as const).filter(field => wanted.has(field)).map(async field => {
          const status = field === 'status';
          if (!isGitRepository) {
            if (status) entry.status = emptyStatus();
            else entry.root = null;
            return;
          }
          if (status) void git.observeWorktreeTopology(directory);
          try {
            if (status) entry.status = await git.getStatus(directory);
            else entry.root = (await git.resolvePrimaryWorktreeRoot(directory)).root;
          }
          catch { entry[field] = null; errors.push(field); }
        }));
        if (errors.length) entry.errors = errors;
        return entry;
      }, failed);
      return res.json({ projects });
    });
  }
  route('get', 'remote-url', 'get remote url', async (git, dir, _, query) => {
    const url = await git.getRemoteUrl(dir, text(query.remote) || 'origin');
    return { url: url && redactRemoteUrl(url) || null };
  });
  route('get', 'current-identity', 'get current git identity', async (git, dir) => summary(await git.getCurrentIdentity(dir)));
  route('get', 'has-local-identity', 'check local git identity', async (git, dir) => ({ hasLocalIdentity: await git.hasLocalIdentity(dir) }));
  route('post', 'set-identity', 'set git identity', async (git, dir, body) => {
    const id = text(body.profileId)?.trim();
    if (!isPlainObject(body) || !id || Object.keys(body).length !== 1) reject('profileId is required');
    if (id === 'global') {
      await git.clearLocalIdentity(dir);
      const global = await git.getGlobalIdentity();
      const profile = global?.userName && global.userEmail ? toPublicGitIdentityProfile({ id, name: global.userName,
        userName: global.userName, userEmail: global.userEmail }) : null;
      return { success: true, profile };
    }
    const stored = git.getProfile(id) || reject('Profile not found', 404);
    const profile = toPublicGitIdentityProfile(stored);
    await git.setLocalIdentity(dir, profile);
    return { success: true, profile };
  });
  registerGitStatusBatchRoute(app, (dir, mode) => whileReachable(dir, async () => {
    const git = await load();
    if (!await git.isGitRepository(dir, probe)) return { isGitRepository: false, status: clean() };
    void git.observeWorktreeTopology(dir);
    return { isGitRepository: true, status: await git.getStatus(dir, { mode }) };
  }));
  const wait = registerGitIndexWriteRoutes(app, load);
  route('get', 'status', 'get git status', async (git, dir, _, query, _req, res) => {
    if (query.afterIndexWrites === '1') {
      await wait(dir);
      if (res.destroyed) return;
    }
    if (!await git.isGitRepository(dir, probe)) return emptyStatus();
    void git.observeWorktreeTopology(dir);
    return git.getStatus(dir, { mode: query.mode === 'light' ? 'light' : undefined });
  }, normalized);
  route('get', 'primary-root', 'resolve git primary root', (git, dir) => git.resolvePrimaryWorktreeRoot(dir));
  route('get', 'toplevel', 'resolve git worktree toplevel', (git, dir) => git.resolveWorktreeTopLevel(dir));
  route('post', 'commit-summaries', 'get git commit summaries', (git, dir, body) => git.getCommitSummaries(dir, body.shas));
  const integrate = {
    plan: (git, body) => git.computeIntegratePlan(body),
    conflicts: (git, body) => git.listIntegrateConflicts(body.directory),
    'conflict-details': (git, body) => git.getIntegrateConflictDetails(body.tempWorktreePath),
    'cherry-pick-status': (git, body) => git.isIntegrateInProgress(body.tempWorktreePath),
    run: (git, body) => runAsUserAction(() => git.integrateWorktreeCommits(fields(body.plan))),
    abort: (git, body) => git.abortIntegrate(fields(body.state)),
    continue: (git, body) => runAsUserAction(() => git.continueIntegrate(fields(body.state))),
  } satisfies Record<string, Integrate>;
  for (const [action, invoke] of Object.entries(integrate)) {
    app.post(`/api/git/integrate/${action}`, async (req, res) => {
      try { res.json(await invoke(await load(), fields(req.body))); }
      catch (cause) { res.status(400).json({ error: fields(cause).message || `Failed to run git integrate ${action}` }); }
    });
  }
  route('get', 'diff', 'get git diff', async (git, dir, _, query) => {
    const path = text(query.path) || reject('path parameter is required');
    const context = parseInt(String(query.context), 10);
    const { diff, submodule } = await git.getPathDiff(dir, { path, staged: query.staged === 'true',
      previousPath: String(query.previousPath ?? '') || undefined, contextLines: Number.isFinite(context) ? context : 3 });
    return { diff, submodule };
  });
  route('post', 'diffs', 'get git diffs', async (git, dir, { paths, staged, context }) => {
    if (!Array.isArray(paths) || !paths.length || paths.length > 1000 || !paths.every(value => isString(value) && value)) {
      reject('paths must be 1 to 1000 non-empty strings');
    }
    const lines = Number(context);
    return { diffs: await git.getPathDiffs(dir, { paths, staged: staged === true, contextLines: Number.isInteger(lines) && lines >= 0 ? lines : 3 }) };
  });
  route('get', 'file-diff', 'get git file diff', async (git, dir, _, query) => {
    const input = text(query.path) || reject('path parameter is required');
    const { original, modified, path, isBinary, submodule } = await git.getFileDiff(dir, { path: input,
      staged: query.staged === 'true', previousPath: String(query.previousPath ?? '') || undefined });
    return { original, modified, path, isBinary: Boolean(isBinary), submodule: submodule ?? null };
  });
  registerGitRangeRoutes(app, load, options);
  for (const action of ['stage', 'unstage'] as const) {
    route('post', action, `${action} git file`, async (git, dir, { paths, path }) => {
      const files = Array.isArray(paths) ? paths : [path];
      if (!files.some(value => isString(value) && value)) reject('path parameter is required');
      await git[`${action}Files`](dir, files);
      return { success: true };
    });
  }
  route('post', 'apply-hunk', 'apply git hunk', async (git, dir, { path, patch, action }) => {
    if (!isString(path) || !path) reject('path parameter is required');
    if (!isString(patch) || !patch.trim()) reject('patch is required');
    if (action !== 'stage' && action !== 'unstage' && action !== 'discard') reject('action must be stage, unstage, or discard');
    await git.applyHunk(dir, path, { patch, action });
    return { success: true };
  });
  app.post('/api/git/pull', refuse);
  app.post('/api/git/push', refuse);
  route('get', 'stashes', 'list stashes', (git, dir) => git.listStashesWithActions(dir));
  route('post', 'stashes/file-counts', 'count stash files', async (git, dir, body) => ({ counts: await git.countStashFiles(dir, body.refs) }));
  route('post', 'stash', 'stash changes', (git, dir, body) => git.stashPush(dir, body));
  route('post', 'stash/apply', 'apply stash', (git, dir, body) => git.stashApply(dir, body));
  route('post', 'stash/drop', 'drop stash', (git, dir, body) => git.stashDrop(dir, body));
  route('post', 'stash/pop', 'pop stash', (git, dir, body) => git.stashPop(dir, body));
  app.post('/api/git/fetch', refuse);
  route('get', 'remotes', 'get remotes', async (git, dir) => {
    const [remotes, urls] = await Promise.all([git.getRemotes(dir), git.getRepositoryRemoteUrls(dir)]);
    const local = new Set(urls.filter(item => isDiskPathRemoteUrl(item.fetchUrl) || isDiskPathRemoteUrl(item.pushUrl)).map(item => item.name));
    return remotes.filter(item => !local.has(item.name)).map(item => ({ name: String(item.name || ''),
      fetchUrl: redactRemoteUrl(item.fetchUrl), pushUrl: redactRemoteUrl(item.pushUrl) }));
  });
  route('delete', 'remotes', 'remove remote', (git, dir, body) => git.removeRemote(dir, { remote: String(body.remote || '').trim() || reject('remote is required') }));
  route('post', 'change-id', 'add a Change-Id', async (_, directory, body) => {
    const { addChangeIdToHead } = await import('../source-control/change-id.js');
    const { sha, changeId, branch } = await addChangeIdToHead(directory, body.expectedHead);
    options.onBranchRewritten?.({ directory, branch });
    return { sha, changeId };
  }, { ...normalized, ...user });
  route('post', 'rebase', 'rebase', (git, dir, { onto }) => git.rebase(dir, isString(onto) ? { onto } : {}), user);
  route('post', 'rebase/abort', 'abort rebase', (git, dir) => git.abortRebase(dir));
  route('post', 'merge', 'merge', (git, dir, { branch }) => git.merge(dir, isString(branch) ? { branch } : {}), user);
  route('post', 'merge/abort', 'abort merge', (git, dir) => git.abortMerge(dir));
  route('post', 'rebase/continue', 'continue rebase', (git, dir) => git.continueRebase(dir), user);
  route('post', 'merge/continue', 'continue merge', (git, dir) => git.continueMerge(dir), user);
  route('get', 'conflict-details', 'get conflict details', (git, dir) => git.getConflictDetails(dir));
  route('get', 'branches', 'get branches', (git, dir, _, query) => git.getBranches(dir, { remote: query.remote === 'live' ? 'live' : 'local' }));
  route('post', 'branch-push-status', 'get branch push status', (git, dir, { branches }) => {
    if (!Array.isArray(branches) || !branches.every(isString)) reject('branches must be an array of branch names');
    return git.getUnpushedBranchCounts(dir, branches);
  });
  route('post', 'branches', 'create branch', (git, dir, { name, startPoint }) =>
    git.createBranch(dir, text(name) || reject('name is required'), isString(startPoint) ? { startPoint } : {}), edit);
  route('delete', 'branches', 'delete branch', (git, dir, { branch, force }) =>
    git.deleteBranch(dir, text(branch) || reject('branch is required'), { force }), required);
  route('put', 'branches/rename', 'rename branch', (git, dir, { oldName, newName }) =>
    git.renameBranch(dir, text(oldName) || reject('oldName is required'), text(newName) || reject('newName is required')), required);
  app.delete('/api/git/remote-branches', refuse);
  route('post', 'checkout', 'checkout branch', (git, dir, body) => git.checkoutBranch(dir, text(body.branch) || reject('branch is required')), edit);
  route('post', 'checkout-commit', 'checkout commit', (git, dir, body) => git.checkoutCommit(dir, commit(body.hash)), edit);
  route('post', 'cherry-pick', 'cherry-pick', (git, dir, body) => git.cherryPick(dir, commit(body.hash)), edit);
  route('post', 'revert-commit', 'revert commit', (git, dir, body) => git.revertCommit(dir, commit(body.hash)), edit);
  route('post', 'reset-to-commit', 'reset', (git, dir, body) => {
    const hash = commit(body.hash);
    const mode = body.mode;
    if (mode !== 'soft' && mode !== 'mixed' && mode !== 'hard') reject('mode must be soft, mixed, or hard');
    return git.resetToCommit(dir, hash, mode, body.force === true);
  }, required);
  trees.register(route);
  route('get', 'log', 'get commit log', (git, dir, _, query) => {
    const max = text(query.maxCount);
    return git.getLog(dir, { maxCount: max ? parseInt(max) : undefined, from: text(query.from), to: text(query.to),
      file: text(query.file), all: query.all === 'true' });
  });
  route('get', 'commit-files', 'get commit files', (git, dir, _, query) => git.getCommitFiles(dir, query.hash || reject('hash parameter is required')));
  route('get', 'commit-diff', 'get commit diff', async (git, dir, _, query) => {
    const hash = first(query.hash) || reject('directory and hash are required');
    const context = Number(query.context ?? 3);
    return { diff: await git.getCommitDiff(dir, { hash, path: first(query.path, true), previousPath: first(query.previousPath, true),
      contextLines: Number.isFinite(context) ? context : 3 }) };
  }, normalized);
  route('get', 'commit-file-diff', 'get commit file diff', (git, dir, _, query) => {
    const hash = text(query.hash) || reject('hash parameter is required');
    if (!hashPattern.test(hash)) reject('hash must be a valid commit SHA');
    return git.getCommitFileDiff(dir, hash, text(query.path) || reject('path parameter is required'), query.binary === 'true',
      String(query.previousPath ?? '') || undefined);
  });
  return { createWorktree: trees.createWorktree, createWorktreeInstanceDisposer };
};
