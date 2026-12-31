import { isPlainObject, isString } from '../shared/guards.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { GitRangeRouteDependencies } from '../../../contracts/lib/git/range-routes.js';
import type { RemoteBranchFetcher } from './refresh-remote-ref.js';
import { createSubmoduleWorkReader } from './worktree-submodule-work.js';
export type { GitRangeRouteDependencies };

type Register = typeof import('../../../contracts/lib/git/range-routes.js').registerGitRangeRoutes;
const directoryError = 'directory parameter is required';
const refsError = 'base and head parameters are required';
function first(value: Request['query'][string]) {
  for (const item of Array.isArray(value) ? value : [value]) {
    if (isString(item) && item.trim()) return item.trim();
  }
  return '';
}
function fetcher({ networkOperations, getSourceControlBinding }: GitRangeRouteDependencies): RemoteBranchFetcher | undefined {
  if (!networkOperations || !(getSourceControlBinding instanceof Function)) return;
  return async (directory, { remote, branch, fullRef }) => {
    const { repository, binding, revision } = await getSourceControlBinding(directory);
    const endpoint = repository.remotes.find(row => row.name === remote)?.fetch;
    if (!endpoint) return false;
    const transportMode = binding ? binding.remotes.find(row => row.name === remote)?.mode : 'system';
    if (!transportMode) return false;
    const { operationId } = await networkOperations.plan({
      operation: 'fetch', directory, repositoryId: repository.repositoryId,
      bindingRevision: revision, configRevision: repository.configRevision,
      remote: { name: remote, endpoint: { displayUrl: endpoint.displayUrl, fingerprint: endpoint.fingerprint } },
      transportMode, sourceRef: `refs/heads/${branch}`, destinationRef: fullRef,
    });
    return (await networkOperations.execute(operationId)).state === 'succeeded';
  };
}
function fail(res: Response, cause: unknown, fallback: string, blame = false) {
  const missing = blame && cause instanceof Error && 'code' in cause && cause.code === 'path_not_found';
  if (!missing) console.error(`${fallback}:`, cause);
  res.status(missing ? 404 : 500).json({ error: (cause instanceof Error && cause.message) || fallback });
}
const invalid = (res: Response, error: string) => res.status(400).json({ error });
export const registerGitRangeRoutes: Register = (app, load, dependencies = {}) => {
  const fetchBranch = fetcher(dependencies);
  app.get('/api/git/range-diff', async ({ query }, res) => {
    const { getRangeDiff } = await load();
    try {
      const { directory, base, head, path } = query;
      if (!directory || !isString(directory)) return invalid(res, directoryError);
      if (!base || !head || !isString(base) || !isString(head)) return invalid(res, refsError);
      const context = Number.parseInt(String(query.context || ''), 10);
      const diff = await getRangeDiff(directory, {
        base, head, includeWorkingTree: query.includeWorkingTree === 'true',
        path: isString(path) && path ? path : undefined, previousPath: String(query.previousPath ?? '') || undefined,
        contextLines: Number.isFinite(context) ? context : 3,
      });
      res.json({ diff });
    } catch (error) { fail(res, error, 'Failed to get git range diff'); }
  });
  app.get('/api/git/range-file-versions', async ({ query }, res) => {
    const { getRangeFileVersions } = await load();
    try {
      const directory = first(query.directory);
      const base = String(query.base ?? '');
      const head = String(query.head ?? '');
      const path = String(query.path ?? '');
      if (!directory) return invalid(res, directoryError);
      if (!base || !head || !path) return invalid(res, 'base, head and path parameters are required');
      res.json(await getRangeFileVersions(directory, {
        base, head, path, previousPath: String(query.previousPath ?? '') || undefined, includeWorkingTree: query.includeWorkingTree === 'true',
      }));
    } catch (error) { fail(res, error, 'Failed to read file versions'); }
  });
  app.get('/api/git/blame', async ({ query }, res) => {
    const { getBlame } = await load();
    try {
      const directory = first(query.directory);
      const path = String(query.path ?? '');
      if (!directory || !path) return invalid(res, 'directory and path parameters are required');
      res.json(await getBlame(directory, path));
    } catch (error) { fail(res, error, 'Failed to read git blame', true); }
  });
  app.get('/api/git/branch-base', async ({ query }, res) => {
    const { getBranchBase } = await load();
    try {
      const directory = first(query.directory);
      if (!directory) return invalid(res, directoryError);
      const branch = first(query.branch);
      if (!branch) return invalid(res, 'branch parameter is required');
      res.json(await getBranchBase(directory, branch));
    } catch (error) { fail(res, error, 'Failed to get branch base'); }
  });
  app.get('/api/git/range-files', async ({ query }, res) => {
    const { getRangeFiles } = await load();
    try {
      const directory = first(query.directory);
      if (!directory) return invalid(res, directoryError);
      const base = first(query.base);
      const head = first(query.head);
      if (!base || !head) return invalid(res, refsError);
      const files = await getRangeFiles(directory, { base, head, includeWorkingTree: query.includeWorkingTree === 'true' });
      res.json({ files });
    } catch (error) { fail(res, error, 'Failed to get git range files'); }
  });
  app.get('/api/git/worktrees/submodule-work', async ({ query }, res) => {
    const directory = first(query.directory);
    if (!directory) return invalid(res, directoryError);
    try {
      const { runGitCommand } = await load();
      const { uncommitted, unpushed } = await createSubmoduleWorkReader(runGitCommand)(directory);
      res.json({ uncommitted, unpushed });
    } catch (error) { fail(res, error, 'Failed to read the work in the worktree submodules'); }
  });
  app.post('/api/git/refresh-remote-ref', async (req, res) => {
    const { refreshRemoteRef } = await load();
    try {
      const directory = first(req.query.directory);
      if (!directory) return invalid(res, directoryError);
      const body = isPlainObject(req.body) ? req.body : {};
      if (!body.ref || !isString(body.ref)) return invalid(res, 'ref parameter is required');
      res.json(await refreshRemoteRef(directory, body.ref, { force: body.force === true, fetchBranch }));
    } catch (error) { fail(res, error, 'Failed to refresh remote git ref'); }
  });
};
