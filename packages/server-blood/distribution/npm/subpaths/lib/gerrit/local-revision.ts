import { binding } from '../../native.js';
import { readBranchChangeIds, runGit } from '../source-control/change-id.js';
export type * from '../../../contracts/lib/gerrit/local-revision.js';
type Api = typeof import('../../../contracts/lib/gerrit/local-revision.js');
const branchRef = binding<(mode: string, branch: string, remote: string) => string | null>('forges.branchRef');
const revision = binding<(head: Awaited<ReturnType<typeof readBranchChangeIds>>['head']) =>
  Awaited<ReturnType<Api['readLocalRevision']>>>('forges.revision');
export const readLocalRevision: Api['readLocalRevision'] = async (directory, branch) =>
  revision((await readBranchChangeIds(directory, branch)).head);
export const readUpstreamBranch: Api['readUpstreamBranch'] = async (directory, branch, primaryRemote, { git = runGit } = {}) => {
  if (!branchRef('upstream', branch, primaryRemote)) return null;
  const read = async (...args: string[]) => (await git(directory, args).catch(() => '')).trim();
  const remote = await read('config', '--get', `branch.${branch}.remote`);
  if (remote !== primaryRemote) return null;
  const tracking = await read('rev-parse', '--symbolic-full-name', `${branch}@{upstream}`);
  const prefix = `refs/remotes/${remote}/`;
  return tracking.startsWith(prefix) ? tracking.slice(prefix.length) || null : null;
};
