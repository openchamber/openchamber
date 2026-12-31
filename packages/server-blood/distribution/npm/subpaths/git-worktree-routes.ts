import { z } from 'zod';
import { binding } from './native.js';
import { reject, text, type Route, type Git, type Load, type Dependencies } from './git-http.js';
import { createWorktreeCreation, hasClientContributorAuthority } from './lib/git/worktree-creation.js';
import { removalSafety } from './lib/git/create-command-lock.js';
import { releaseWorktreeLocations } from './lib/git/worktree-locations.js';
import { isRecord } from './lib/shared/guards.js';
import type { Request } from './lib/shared/http-contracts.js';
import type { WorktreeCreationInput } from './lib/git/worktree-creation.js';
const creationInput = (req: Request): WorktreeCreationInput => isRecord(req.body) ? req.body : {};
type API = typeof import('../contracts/lib/git/routes.js');
export const createWorktreeInstanceDisposer: API['createWorktreeInstanceDisposer'] = ({ buildOpenCodeUrl, getOpenCodeAuthHeaders }) =>
  async directory => releaseWorktreeLocations(directory, buildOpenCodeUrl('/', ''), getOpenCodeAuthHeaders());
type Trees = Awaited<ReturnType<Git['getWorktrees']>>;
const annotate = binding<(trees: Trees, records: object[]) => Trees>('git.listedProvenance');
const title = z.object({ title: z.string(), by: z.enum(['user', 'agent']).default('user'), session: z.string().optional() });
const pin = z.object({ pinned: z.boolean(), list: z.string().nullish() });
const unavailable = () => reject('Worktree bootstrap storage is not available', 501);
const normalized = { normalize: true };
const action = { ...normalized, user: true };
type TreeServices = {
  register(route: Route): void;
  list(git: Git, directory: string): Promise<Trees>;
  createWorktree: ReturnType<API['registerGitRoutes']>['createWorktree'];
};
export function treeServices(options: Dependencies, getGitLibraries: Load): TreeServices {
  const { buildOpenCodeUrl, getOpenCodeAuthHeaders, contributorProvenance, worktreeBootstrapStore: bootstrapStore,
    networkOperations, getSourceControlBinding, resolveChangeRequestSource, createHttpsCredentialReference, resolveSourceControlAccount } = options;
  const disposeInstance = buildOpenCodeUrl && getOpenCodeAuthHeaders ? createWorktreeInstanceDisposer({ buildOpenCodeUrl, getOpenCodeAuthHeaders }) : undefined;
  const isContributorCheckout = contributorProvenance?.read ? async (directory: string) =>
    (await contributorProvenance.read(directory)).provenance?.kind === 'contributor-fork' : undefined;
  const creation = createWorktreeCreation({ getGitLibraries, networkOperations, getSourceControlBinding, contributorProvenance, resolveChangeRequestSource,
    createHttpsCredentialReference, resolveSourceControlAccount, worktreeBootstrapStore: bootstrapStore, disposeInstance });
  const list = async (git: Git, directory: string) => {
    const trees = await git.getWorktrees(directory);
    if (contributorProvenance?.readMany) annotate(trees, await contributorProvenance.readMany(trees.map(tree => tree.path)));
    if (trees.length) void git.observeWorktreeTopology(directory);
    return trees;
  };
  function register(route: Route) {
    route('get', 'worktrees', 'get worktrees', list);
    route('put', 'worktrees/title', 'set the task title', async (git, directory, body) => {
      const input = title.safeParse(body).data;
      if (!input) reject('title must be a string');
      return git.setLinkedTaskTitle(directory, input);
    }, action);
    route('put', 'worktrees/pin', 'pin the worktree', async (git, directory, body) => {
      const input = pin.safeParse(body).data;
      if (!input) reject('pinned must be a boolean');
      return git.setWorktreePinned(directory, input.pinned, input.list ?? null);
    }, action);
    route('post', 'worktrees/validate', 'validate worktree creation', async (git, directory, _body, _query, req) => {
      const body = creationInput(req);
      if (hasClientContributorAuthority(body)) reject('Invalid contributor worktree request', 400, 'INVALID_CONTRIBUTOR_WORKTREE');
      return git.validateWorktreeCreate(directory, await creation.validationInput(directory, body), { bootstrapStore });
    });
    route('post', 'worktrees', 'create worktree', (_, directory, _body, _query, req) => creation.create(directory, creationInput(req)), { user: true });
    route('post', 'worktrees/preview', 'preview worktree', (git, directory, _body, _query, req) => git.previewWorktreeCreate(directory, creationInput(req)));
    route('get', 'worktrees/bootstrap-status', 'get worktree bootstrap status', async (git, directory) => {
      if (!bootstrapStore?.read || !bootstrapStore.write) return unavailable();
      return git.getWorktreeBootstrapStatus(directory, { bootstrapStore, disposeInstance });
    });
    route('delete', 'worktrees', 'remove worktree', async (git, directory, body, _, req) => {
      const target = text(body.directory) || reject('worktree directory is required');
      if (!bootstrapStore?.remove) return unavailable();
      const removed = await git.removeWorktree(directory, { directory: target, ...removalSafety(req.path, body.discardChanges === true),
        deleteLocalBranch: body.deleteLocalBranch === true, teardownCommand: text(body.teardownCommand), isContributorCheckout, disposeInstance }, { bootstrapStore });
      return { success: Boolean(removed) };
    }, action);
    route('post', 'worktrees/teardown', 'tear down worktree', async (git, directory, body) => {
      const target = text(body.directory) || reject('worktree directory is required');
      await git.teardownWorktree(directory, { directory: target, teardownCommand: text(body.teardownCommand), isContributorCheckout });
      return { success: true };
    }, action);
    route('post', 'worktrees/snapshot', 'snapshot worktree', (git, directory, body) => git.snapshotWorktree(directory, { ref: body.ref }), normalized);
    route('get', 'worktrees/archives', 'list worktree archives', async (git, directory) => ({ archives: await git.listWorktreeArchives(directory) }), normalized);
    route('post', 'worktrees/archives', 'archive worktree', async (git, directory, body) => {
      const target = text(body.directory) || reject('worktree directory is required');
      if (!bootstrapStore?.remove) return unavailable();
      return git.archiveWorktree(directory, { directory: target, id: body.id, sessionIds: body.sessionIds, title: body.title, disposeInstance }, { bootstrapStore });
    }, action);
    route('post', 'worktrees/archives/restore', 'restore worktree archive', (git, directory, body) => git.restoreWorktreeArchive(directory, { id: body.id }), action);
    route('delete', 'worktrees/archives', 'delete worktree archive', (git, directory, body) =>
      git.deleteWorktreeArchive(directory, { id: body.id, deleteBranch: body.deleteBranch === true }), action);
    route('get', 'worktree-type', 'determine worktree type', async (git, directory) => ({ linked: await git.isLinkedWorktree(directory) }));
    route('post', 'validate-directory', 'validate worktree directory', (git, directory, body) =>
      git.validateWorktreeDirectory(directory, text(body.worktreeRoot) || reject('worktreeRoot is required')), { fromBody: true });
    route('post', 'canonicalize-worktree-state', 'canonicalize worktree state', (git, directory) => git.canonicalizeWorktreeState(directory), { fromBody: true });
  }
  return { register, list, createWorktree: creation.create };
}
