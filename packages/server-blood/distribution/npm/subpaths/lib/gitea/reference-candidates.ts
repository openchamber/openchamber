import { binding } from '../../native.js';
import { isPlainObject } from '../shared/guards.js';
import type { GiteaQuery } from './client.js';
type Factory = typeof import('../../../contracts/lib/gitea/reference-candidates.js').createReferenceCandidates;
type Source = Parameters<Factory>[0];
type Repo = Awaited<ReturnType<Source['network']>>['primary'];
type List = ReturnType<Factory>['listReferenceCandidates'];
type Query = { path: string; query: GiteaQuery; loginKey: string | null };
const plan = binding<(input: Parameters<List>[1], primary: Repo, last: Repo, path: Source['repoPath']) => Query>('forges.candidateQuery');
const candidates = binding<(query: Query, primary: Repo, page: Awaited<ReturnType<Source['client']['page']>>,
  plain: typeof isPlainObject) => Awaited<ReturnType<List>>>('forges.candidates');
export const createReferenceCandidates: Factory = ({ network, repoPath, readCurrentLogin, client, malformed }) => ({
  async listReferenceCandidates(directory, options) {
    const { primary, targets } = await network(directory, null, options.remote);
    const request = plan(options, primary, targets.at(-1) ?? targets[0], repoPath);
    if (request.loginKey) request.query[request.loginKey] = await readCurrentLogin();
    const result = await client.page(request.path, request.query, { page: options.page, limit: 50 });
    return candidates(request, primary, result, isPlainObject);
  },
  async readPullDetail(repo, number) {
    const raw = await client.get(`${repoPath(repo)}/pulls/${number}`);
    if (!isPlainObject(raw)) throw malformed();
    return raw;
  },
});
