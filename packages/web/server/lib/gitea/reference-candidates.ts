import { isPlainObject } from '../shared/guards.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { GiteaQuery, createGiteaClient } from './client.js';
import type { CandidateOptions, CandidatePage } from './references-across.js';

type Repository = { owner: string; name: string };
type NetworkRepo = { raw: JsonObject & { id: number }; project: Repository & { url: string } };

interface ReferenceCandidateDeps {
  client: Pick<ReturnType<typeof createGiteaClient>, 'get' | 'page'>;
  network(directory: string, selector: null, remote: string): Promise<{ primary: NetworkRepo; targets: [NetworkRepo, ...NetworkRepo[]] }>;
  readCurrentLogin(): Promise<string>;
  repoPath(repo: Repository): string;
  malformed(): Error;
}

const PAGE_LIMIT = 50;
const upstreamState = (state: string) => {
  if (state === 'closed' || state === 'merged') return 'closed';
  return state === 'all' ? 'all' : 'open';
};

const fieldOf = (value: JsonValue | undefined, key: string) => (isPlainObject(value) ? value[key] : undefined);
const isPull = (raw: JsonValue) => fieldOf(raw, 'pull_request') != null;

export const createReferenceCandidates = ({ client, network, readCurrentLogin, repoPath, malformed }: ReferenceCandidateDeps) => ({
  async listReferenceCandidates(directory: string, options: CandidateOptions): Promise<CandidatePage> {
    const { primary, targets } = await network(directory, null, options.remote);
    const state = upstreamState(options.state);
    const page = { page: options.page, limit: PAGE_LIMIT };
    const repoOf = (repo: NetworkRepo): CandidatePage['repo'] => ({
      owner: repo.project.owner, name: repo.project.name, url: repo.project.url, source: repo === primary ? 'origin' : 'upstream',
    });
    const withPeople = async (query: GiteaQuery) => {
      if (options.people === 'created') query.created_by = await readCurrentLogin();
      if (options.people === 'assigned') query.assigned_by = await readCurrentLogin();
      return query;
    };
    if (options.kind === 'issue') {
      const result = await client.page(`${repoPath(primary.project)}/issues`, await withPeople({ type: 'issues', state, q: options.query }), page);
      return {
        repo: repoOf(primary),
        entries: result.items.map((raw) => ({ raw, keep: isPlainObject(raw) && !isPull(raw) })),
        hasMore: result.hasMore,
        // external: https://github.com/go-gitea/gitea/blob/v1.21.11/routers/api/v1/repo/issue.go Gitea's issue endpoints always sort by creation, newest first
        order: 'created',
        needsDetail: false,
      };
    }
    const target = targets.at(-1) ?? targets[0];
    if (options.people === 'any' && !options.query && options.state !== 'merged') {
      const result = await client.page(`${repoPath(target.project)}/pulls`, { state, sort: 'recentupdate' }, page);
      return {
        repo: repoOf(target),
        entries: result.items.map((raw) => ({ raw, keep: isPlainObject(raw) })),
        hasMore: result.hasMore,
        order: 'updated',
        needsDetail: false,
      };
    }
    const merged = (raw: JsonValue) => options.state !== 'merged' || fieldOf(fieldOf(raw, 'pull_request'), 'merged') === true;
    if (options.people === 'reviewRequested') {
      const result = await client.page('/repos/issues/search', {
        type: 'pulls', state, q: options.query, owner: target.project.owner, review_requested: true,
      }, page);
      const inTarget = (raw: JsonValue) => {
        const repository = fieldOf(raw, 'repository');
        return isPlainObject(repository) && Number(repository.id) === target.raw.id;
      };
      return {
        repo: repoOf(target),
        entries: result.items.map((raw) => ({ raw, keep: inTarget(raw) && isPull(raw) && merged(raw) })),
        hasMore: result.hasMore,
        order: 'created',
        needsDetail: true,
      };
    }
    const result = await client.page(`${repoPath(target.project)}/issues`, await withPeople({ type: 'pulls', state, q: options.query }), page);
    return {
      repo: repoOf(target),
      entries: result.items.map((raw) => ({ raw, keep: isPlainObject(raw) && isPull(raw) && merged(raw) })),
      hasMore: result.hasMore,
      order: 'created',
      needsDetail: true,
    };
  },

  async readPullDetail(repo: Repository, number: number) {
    const raw = await client.get(`${repoPath(repo)}/pulls/${number}`);
    if (!isPlainObject(raw)) throw malformed();
    return raw;
  },
});
