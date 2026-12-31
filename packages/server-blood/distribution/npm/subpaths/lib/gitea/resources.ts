import { binding } from '../../native.js';
import { outcome } from '../../forge-write.js';
import { documentDataUrl } from '../source-control/document-versions.js';
import { notApplied } from '../source-control/mutation-classification.js';
import { changeRequestNetworkTarget } from '../source-control/repository-network.js';
import { isPlainObject, isPresent, isString } from '../shared/guards.js';
import { mapLimited } from '../shared/map-limited.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import { createPeopleReader } from './people.js';
import { createReferenceCandidates } from './reference-candidates.js';
import { resolveGiteaReposFromDirectory } from './repo.js';
import { giteaBranchFlags, giteaItemWrites } from './item-writes.js';
import { canDismissReviews, giteaReviewMethods, readReviewContext } from './review-summaries.js';
import { readTimelineCommits, readTimelineReferences, withIssueReferences, withReferences } from './references.js';
import { asDraftTitle, asReadyTitle, branchRepoId, liveChangeRequestSummary, liveIssueSummary, mapGiteaChangedFile,
  mapGiteaCI, mapGiteaComment, mapGiteaIssue, mapGiteaPull, mapGiteaRepo, mapGiteaReviewBody, mapGiteaReviewComment,
  mapGiteaUser, splitUnifiedDiff, SUBMITTED_REVIEW_STATES, type GiteaProject } from './mappers.js';
import type { GiteaBody, GiteaQuery } from './client.js';
export type { GiteaResourceOptions } from '../../../contracts/lib/gitea/resources.js';
type Create = typeof import('../../../contracts/lib/gitea/resources.js').createGiteaResourceService;
type Service = ReturnType<Create>;
type Result<K extends keyof Service> = Awaited<ReturnType<Service[K]>>;
type Params<K extends keyof Service> = Parameters<Service[K]>;
type Repo = Result<'findChangeRequest'>['target'];
type Repository = Pick<GiteaProject, 'owner' | 'name'>;
type Selector = Repository | null | undefined;
type Remote = string | null | undefined;
type List = NonNullable<Params<'listIssues'>[1]>;
type Writes = Parameters<typeof giteaItemWrites>[0];
type Target = Params<'reconcileStateMutation'>[0];
type Input = JsonValue | undefined;
type Coordinate = Parameters<Writes['requireExpected']>[0];
type Plan = { query: GiteaQuery; login: string; search: boolean; simple: boolean };
type Resolution = 'resolveIssueMutation' | 'resolveChangeRequestMutation' | 'resolveCreateMutation';
const plan = binding<(options: List, pulls: boolean) => Plan>('forges.teaQuery');
const upstreamStatusOf = binding<typeof import('../source-control/mutation-classification.js').upstreamStatusOf>('forges.teaStatus');
const filter = binding<(items: JsonValue[], labels: List['labels'], repo: number | null, issues: boolean) => JsonValue[]>('forges.teaFilter');
const resolve = binding<<K extends Resolution>(context: Params<K>[0], target: Repo, request: Coordinate,
  source?: Repo) => Result<K>>('forges.teaCoordinates');
const expected = binding<(requested: Coordinate, actual: Coordinate, label: string, mark?: typeof notApplied) => void>('forges.teaExpected');
const choices = binding<<K extends 'labels' | 'branches' | 'ids'>(mode: K, label: string, rows: JsonValue[], names?: string[]) =>
  K extends 'labels' ? Result<'listLabels'> : K extends 'branches' ? string[] : number[]>('forges.teaChoices');
const reviewers = binding<(label: string, current: Input, users: JsonValue[], wanted: string[], reviews: JsonValue[] | null,
  states: typeof SUBMITTED_REVIEW_STATES) => { add: string[]; remove: string[] }>('forges.teaReviewers');
const reconcile = binding<<K extends 'reconcileStateMutation' | 'reconcileSetMutation' | 'reconcileChangeRequestMutation'>(
  kind: string, data: Input | NonNullable<ReturnType<typeof mapGiteaPull>>, value?: string | string[]) => Result<K>>('forges.teaOutcome');
const threads = binding<(raw: JsonObject, viewer: string, pending: JsonObject | null, drafts: JsonValue[],
  published: JsonValue[]) => Result<'reviewState'>>('forges.teaThreads');
const validateComment = binding<(raw: Input, origin: string, target: Target, number: number | undefined, label: string,
  decoder: typeof decode) => void>('forges.teaCommentTarget');
const payload = binding<(input: Params<'addReviewComment' | 'reviewChangeRequest'>[0], pending?: JsonObject | null) =>
  GiteaBody>('forges.teaReviewPayload');
function decode(path: string) {
  try { return decodeURIComponent(path); } catch { return null; }
}
const limits = { limit: 50, maxItems: 2000 };
const seg = encodeURIComponent;
const repoPath = ({ owner, name }: Repository) => `/repos/${seg(owner)}/${seg(name)}`;
const itemPath = (target: Target, path = 'pulls') => `${repoPath(target)}/${path}/${target.number}`;
const reviewsPath = (target: Target) => `${itemPath(target)}/reviews`;
const commentPath = (target: Target, id: string) => `${repoPath(target)}/issues/comments/${seg(id)}`;
const error = (message: string, status: number, code?: string) => {
  const failure = Object.assign(new Error(message), { status });
  return code ? Object.assign(failure, { code }) : failure;
};
const object = (value: Input): value is JsonObject => isPlainObject(value);
const integer = (value: Input | Repository): value is number => Number.isInteger(value);
const hasId = (value: Input): value is Repo['raw'] => object(value) && integer(value.id);
const field = (value: Input, key: string) => object(value) ? value[key] : undefined;
const row = (value: Input) => {
  if (!object(value)) throw new TypeError('Missing response object');
  return value;
};
const required = <T>(value: T | null, message: string): T => {
  if (!value) throw new Error(message);
  return value;
};
const bestEffort = async <T>(read: () => Promise<T>) => {
  try { return await read(); }
  catch (cause) { if (upstreamStatusOf(cause) === 401) throw cause; return null; }
};
const newest = (a: JsonObject | null, b: JsonObject) => !a || (isString(b.number) && isString(a.number)
  ? b.number > a.number : Number(b.number) > Number(a.number)) ? b : a;
const pendingFor = (reviews: JsonValue[], viewer: string) => reviews.find((r): r is JsonObject =>
  object(r) && r.state === 'PENDING' && field(r.user, 'login') === viewer) ?? null;

export const createGiteaResourceService: Create = ({ client, origin, provider = 'gitea', providerLabel: label = 'Gitea',
  resolveRepos = resolveGiteaReposFromDirectory, sshUrl = null }) => {
  const identity = { provider, instance: origin };
  const invalid = (what: string) => `${label} returned an invalid ${what}`;
  const checkId = (raw: Input, what: string) => {
    if (!object(raw) || !integer(raw.id)) throw new Error(invalid(what));
  };
  const collection = (raw: Input, message: string): JsonValue[] => {
    if (!Array.isArray(raw)) throw new Error(message);
    return raw;
  };
  const show = async (repo: Repository | number, remote?: string): Promise<Repo> => {
    const raw = await client.get(integer(repo) ? `/repositories/${repo}` : repoPath(repo));
    if (!hasId(raw)) throw new Error(invalid('repository'));
    return { raw, project: required(mapGiteaRepo(raw, identity, remote), invalid('repository')) };
  };
  const sourcesFor = async (directory: string, remote: Remote): Promise<[Repo, ...Repo[]]> => {
    const resolved = await resolveRepos(directory, origin, remote, { sshUrl });
    const sources: Repo[] = [];
    for (const repo of resolved.repos) {
      const current = await show(repo, repo.remoteName);
      if (!sources.some(source => current.project.id === source.project.id)) sources.push(current);
    }
    const [first, ...others] = sources;
    if (!first) throw Object.assign(new Error(`No ${label} repository found for the repository remotes`), { code: 'GITEA_NO_REPOSITORY' });
    return [first, ...others];
  };
  async function parents(sources: [Repo, ...Repo[]], complete: boolean) {
    const targets: [Repo, ...Repo[]] = [...sources];
    for (const repo of sources) {
      const id = field(repo.raw.parent, 'id');
      if (!integer(id) || targets.some(item => item.raw.id === id)) continue;
      const parent = complete ? await show(id) : await bestEffort(() => show(id));
      if (parent) targets.push(parent);
    }
    return targets;
  }
  async function network(directory: string, selector: Selector, remote: Remote, complete = false, linked = false) {
    if (linked && selector) {
      const target = await show(selector);
      const targets: [Repo] = [target];
      return { primary: target, target, targets };
    }
    const [primary] = await sourcesFor(directory, remote);
    const targets = await parents([primary], complete || Boolean(selector));
    const target = selector ? targets.find(({ project }) => project.owner.toLowerCase() === selector.owner.toLowerCase()
      && project.name.toLowerCase() === selector.name.toLowerCase()) : primary;
    if (!target) throw error(`${label} repository is outside the bound repository network`, 404);
    return { primary, target, targets };
  }
  const requirePull = (raw: Input, project: GiteaProject) => required(mapGiteaPull(raw, identity, project), invalid('pull request'));
  const requireIssue = (raw: Input, project: GiteaProject) => {
    if (object(raw) && raw.pull_request != null) throw error(`${label} issue #${raw.number} is a pull request`, 404);
    return required(mapGiteaIssue(raw, identity, project), invalid('issue'));
  };
  async function find(directory: string, number: number, project: Selector, remote: Remote, linked = false) {
    const net = await network(directory, project, remote, true, linked);
    for (const target of project ? [net.target] : net.targets) {
      let raw;
      try { raw = await client.get(`${repoPath(target.project)}/pulls/${number}`); }
      catch (cause) { if (upstreamStatusOf(cause) === 404) continue; throw cause; }
      if (changeRequestNetworkTarget(net.targets, branchRepoId(field(raw, 'base')), (item, id) => item.raw.id === id) !== target) {
        throw new Error(`${label} returned a pull request of another repository`);
      }
      return { target, raw: row(raw), request: requirePull(raw, target.project), net };
    }
    throw error(`${label} pull request #${number} was not found`, 404);
  }
  async function headProject({ target, raw, net }: Awaited<ReturnType<typeof find>>) {
    const id = branchRepoId(raw.head);
    if (id === null || id === target.raw.id) return null;
    return net.targets.find(repo => repo.raw.id === id)?.project ?? mapGiteaRepo(field(raw.head, 'repo'), identity) ?? (await show(id)).project;
  }
  let login: Promise<string> | undefined;
  const readCurrentLogin = () => login ??= client.get('/user').then(raw => {
    if (!object(raw) || !isString(raw.login) || !raw.login) throw new Error(invalid('current user'));
    return raw.login;
  });
  const readCI = (repo: Repository, sha: Input) => isString(sha) && sha
    ? bestEffort(async () => mapGiteaCI(await client.get(`${repoPath(repo)}/commits/${seg(sha)}/status`, { limit: 50 }), identity)) : null;
  const readReviews = (path: string) => client.collection(path, {}, {
    ...limits, message: `${label} pull request has more reviews than OpenChamber reads`,
  });
  const readComments = async (path: string, review = false) => collection(await client.get(`${path}/comments`),
    review ? `${label} returned invalid review comments` : invalid('comment list'));
  const repoUsers: Writes['repoUsers'] = async (repo, kind = 'collaborators') => kind === 'assignees'
    ? collection(await client.get(`${repoPath(repo)}/assignees`), invalid('assignee list'))
    : client.collection(`${repoPath(repo)}/collaborators`, {}, limits);
  const readList = async (directory: string, options: List, pulls: boolean) => {
    const { query, simple, search, login } = plan(options, pulls);
    const { targets, primary } = await network(directory, null, options.remote);
    const target = pulls ? targets.at(-1) ?? primary : primary;
    if (search) query.owner = target.project.owner;
    if (login) query[login] = await readCurrentLogin();
    const repo = repoPath(target.project);
    const page = options.page ?? 1;
    const result = await client.page(search ? '/repos/issues/search' : `${repo}/${simple ? 'pulls' : 'issues'}`, query, { page, limit: 20 });
    const items = filter(result.items, options.labels, search ? target.raw.id : null, !pulls);
    if (pulls && !simple) {
      result.items = items;
      const details = await mapLimited(items, 4, item => client.get(`${repo}/pulls/${row(item).number}`));
      return { items: details.filter(item => options.state !== 'merged' || field(item, 'merged') === true), target, page, hasMore: result.hasMore };
    }
    return { items, target, page, hasMore: result.hasMore };
  };
  const branchPull = async (target: Repo, branch: string, sources: Repo[]) => {
    const path = `${repoPath(target.project)}/pulls`;
    const matches = (raw: Input): raw is JsonObject => object(raw) && field(raw.head, 'ref') === branch
      && sources.some(source => source.raw.id === branchRepoId(raw.head)) && branchRepoId(raw.base) === target.raw.id;
    const closed: JsonObject[] = [];
    if (target.project.defaultBranch) {
      for (const source of sources) {
        const head = source.raw.id === target.raw.id ? seg(branch) : `${seg(source.project.owner)}:${seg(branch)}`;
        try {
          const raw = await client.get(`${path}/${seg(target.project.defaultBranch)}/${head}`);
          if (!matches(raw)) continue;
          if (raw.state === 'open') return { raw, history: null };
          closed.push(raw);
        } catch (cause) { if (upstreamStatusOf(cause) !== 404) throw cause; }
      }
    }
    for (let page = 1; page <= 5; page++) {
      const open = await client.page(path, { state: 'open', sort: 'recentupdate' }, { page, limit: 50 });
      const raw = open.items.find(matches);
      if (raw) return { raw, history: null };
      if (open.hasMore) continue;
      const recent = await client.page(path, { state: 'closed', sort: 'recentupdate' }, { page: 1, limit: 50 });
      return { raw: null, history: [...closed, ...recent.items.filter(matches)].reduce<JsonObject | null>(newest, null) };
    }
    throw new Error(`${label} repository has more open pull requests than OpenChamber scans for a branch`);
  };
  const issueAt = async (project: GiteaProject, number: number) => requireIssue(await client.get(`${repoPath(project)}/issues/${number}`), project);
  const projectOfTarget: Writes['projectOfTarget'] = ({ repoId, owner, name }) => ({
    ...identity, id: String(repoId), owner, name, url: `${origin}/${owner}/${name}`,
  });
  const requireExpected: Writes['requireExpected'] = (a, b, options) => expected(a, b, label, options?.beforeWrite ? notApplied : undefined);
  const checkPull = (raw: Input, repoId: number) => {
    if (branchRepoId(field(raw, 'base')) !== repoId) throw new Error(`${label} returned a pull request outside the resolved mutation target`);
    return row(raw);
  };
  const readTargetPull = async (target: Target) => checkPull(await client.get(itemPath(target)), Number(target.repoId));
  const currentPull = async (target: Target) => requirePull(await readTargetPull(target), projectOfTarget(target));
  const editDraft = async ({ providerTarget: target, expectedTarget: { number, headSha } }: Params<'draftChangeRequest'>[0], draft: boolean) => {
    const current = await currentPull(target);
    requireExpected({ number, headSha }, current, { beforeWrite: true });
    if (current.draft === draft) return draft;
    const title = draft ? asDraftTitle(current.title) : asReadyTitle(current.title);
    return requirePull(await client.patch(itemPath(target), { title }), projectOfTarget(target)).draft;
  };
  const labelsFor = (repo: Repository) => client.collection(`${repoPath(repo)}/labels`, {}, limits);
  const checkComment = async ({ providerTarget, expectedTarget, commentId }: Params<'deleteIssueComment'>[0]) => {
    const path = commentPath(providerTarget, commentId);
    validateComment(await client.get(path), origin, providerTarget, expectedTarget.number, label, decode);
    return path;
  };
  const pending = async (target: Target) => pendingFor(...await Promise.all([readReviews(reviewsPath(target)), readCurrentLogin()]));
  const hasDraft = async (target: Target, id: string) => {
    const draft = await pending(target);
    return draft && (await readComments(`${reviewsPath(target)}/${draft.id}`, true)).some(entry => String(field(entry, 'id')) === id);
  };
  const draftPath = async (target: Target, id: string) => {
    if (!await hasDraft(target, id)) throw error('Review comment is not a draft of yours on this pull request', 409, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
    return commentPath(target, id);
  };
  const mismatch = (message: string) => error(`${label} mutation ${message}`, 409, 'SOURCE_CONTROL_MUTATION_REMOTE_MISMATCH');
  const malformed = (message: string) => new Error(message);
  return {
    ...giteaItemWrites({ client, targetRepo: ({ owner, name }) => ({ owner, name }), repoPath, providerLabel: label, requireIssue,
      projectOfTarget, malformed, repoUsers, requirePull, requireExpected, readTargetPull }),
    ...createPeopleReader({ network, repoUsers, mapUser: mapGiteaUser, identity }),
    ...createReferenceCandidates({ client, network, readCurrentLogin, repoPath, malformed: () => malformed(invalid('pull request')) }),
    async changeRequestStatus(directory, branch, remote) {
      const sources = await sourcesFor(directory, remote);
      const targets = await parents(sources, true);
      const [first] = sources;
      const resolvedRemoteName = first.project.remoteName ?? null;
      let selection: { raw: JsonObject; project: GiteaProject } | null = null;
      for (const target of targets) {
        const { raw, history } = await branchPull(target, branch, sources);
        if (raw) { selection = { raw, project: target.project }; break; }
        if (!selection && history && branchRepoId(history.head) === first.raw.id) selection = { raw: history, project: target.project };
      }
      if (!selection) return { identity, project: first.project, branch, changeRequest: null, resolvedRemoteName, defaultBranch: first.project.defaultBranch ?? null };
      const { project, raw } = selection;
      const changeRequest = requirePull(raw, project);
      return { identity, project, branch, changeRequest, ci: await readCI(project, changeRequest.headSha),
        canMerge: changeRequest.state === 'open' && changeRequest.mergeable === true, resolvedRemoteName, defaultBranch: project.defaultBranch ?? null };
    },
    async listChangeRequests(directory, options = {}) {
      const { items, target, page, hasMore } = await readList(directory, options, true);
      return { items: items.map(item => requirePull(item, target.project)), page, hasMore };
    },
    async listIssues(directory, options = {}) {
      const { items, target, page, hasMore } = await readList(directory, options, false);
      return { items: items.map(item => requireIssue(item, target.project)), page, hasMore };
    },
    async getIssue(directory, number, selector, remote, { linked, includeReferences } = {}) {
      const { target } = await network(directory, selector, remote, false, linked);
      const issue = await issueAt(target.project, number);
      return includeReferences ? withIssueReferences(client, repoPath(target.project), issue, number) : issue;
    },
    async issueComments(directory, number, selector, remote, { linked } = {}) {
      const { target } = await network(directory, selector, remote, false, linked);
      const issue = await issueAt(target.project, number);
      const [comments, viewer] = await Promise.all([readComments(`${repoPath(target.project)}/issues/${number}`), readCurrentLogin().catch(() => null)]);
      return comments.map(raw => required(mapGiteaComment(raw, identity, issue.url, viewer), invalid('issue comment')));
    },
    async projectUpstream(directory, remote) {
      const { primary, targets } = await network(directory, null, remote);
      const id = field(primary.raw.parent, 'id');
      if (!integer(id)) return { identity, isFork: false, upstream: null };
      return { identity, isFork: true, upstream: (targets.find(item => item.raw.id === id) ?? await show(id)).project };
    },
    async projectBranches(directory, selector, remote) {
      const { target } = await network(directory, selector, remote, true);
      return choices('branches', label, await client.collection(`${repoPath(target.project)}/branches`, {}, {
        ...limits, message: `${label} repository has more branches than OpenChamber reads`,
      }));
    },
    async listLabels(directory, selector, remote) {
      const { target } = await network(directory, selector, remote);
      return choices('labels', label, await labelsFor(target.project));
    },
    async findChangeRequest(directory, number, selector, remote) {
      const found = await find(directory, number, selector, remote);
      return { target: found.target, request: found.request, headProject: await headProject(found) };
    },
    async changeRequestPatch(directory, number, { project, remote, linked } = {}) {
      const { target } = await find(directory, number, project, remote, linked);
      const patch = await client.text(`${repoPath(target.project)}/pulls/${number}.diff`);
      if (!isString(patch)) throw new Error(invalid('pull request diff'));
      return { patch, meta: { owner: target.project.owner, repo: target.project.name, number } };
    },
    async changeRequestFileContents(directory, number, { project, remote, path, previousPath, status, binary, linked }) {
      const { target, raw } = await find(directory, number, project, remote, linked);
      const base = raw.merge_base;
      const head = field(raw.head, 'sha');
      if (![base, head].every(sha => /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(String(sha)))) throw new Error(`${label} returned invalid pull request refs`);
      const read = async (file: string, ref: Input) => {
        const url = `${repoPath(target.project)}/raw/${file.split('/').map(seg).join('/')}`;
        if (binary) {
          const bytes = await client.bytes(url, { ref });
          if (bytes === null) throw new TypeError('Missing file bytes');
          return documentDataUrl(bytes);
        }
        const text = await client.text(url, { ref });
        if (!isString(text)) throw new Error(`${label} returned invalid file contents`);
        if (Buffer.byteLength(text) > 5242880) throw error('This file is too large to show in full', 413, 'file-too-large');
        return text;
      };
      const [original, modified] = await Promise.all([status === 'A' ? '' : read(previousPath || path, base), status === 'D' ? '' : read(path, head)]);
      return { original, modified };
    },
    async liveSummaries({ refs = [], issueRefs = [] }) {
      const [pulls, issues] = await Promise.all([
        mapLimited(refs, 4, ref => bestEffort(async () => {
          if (!ref) return null;
          const repo = { owner: ref.owner, name: ref.repo };
          const raw = await client.get(`${repoPath(repo)}/pulls/${ref.number}`);
          const ci = field(raw, 'state') === 'open' && field(raw, 'merged') !== true ? await readCI(repo, field(field(raw, 'head'), 'sha')) : null;
          return liveChangeRequestSummary(ref, raw, ci);
        })),
        mapLimited(issueRefs, 4, ref => bestEffort(async () => ref ? liveIssueSummary(ref,
          await client.get(`${repoPath({ owner: ref.owner, name: ref.repo })}/issues/${ref.number}`)) : null)),
      ]);
      return { summaries: pulls.filter(isPresent), issueSummaries: issues.filter(isPresent) };
    },
    async changeRequestContext(directory, number, options = {}) {
      const found = await find(directory, number, options.project, options.remote, options.linked);
      const { target, request, raw } = found;
      const repo = repoPath(target.project);
      const path = `${repo}/pulls/${number}`;
      const [comments, reviews, diff, changed, ci, head, commits, links, viewer] = await Promise.all([
        readComments(`${repo}/issues/${number}`), readReviews(`${path}/reviews`),
        options.includeDiff ? client.text(`${path}.diff`) : '',
        options.includeDiff ? client.collection(`${path}/files`, {}, { ...limits,
          message: `${label} pull request has more changed files than OpenChamber reads` }) : [],
        readCI(target.project, request.headSha), headProject(found),
        options.includeTimeline ? readTimelineCommits(client, repo, number) : null,
        options.includeTimeline && options.includeReferences ? readTimelineReferences(client, repo, number) : [],
        readCurrentLogin().catch(() => null),
      ]);
      const inline = reviews.filter(review => object(review) && integer(review.id) && Number(review.comments_count) > 0);
      const lists = await mapLimited(inline, 4, review => client.get(`${path}/reviews/${row(review).id}/comments`));
      const reviewComments = lists.flatMap(list => Array.isArray(list) ? list : [])
        .map(comment => mapGiteaReviewComment(comment, identity, request.url)).filter(isPresent);
      const issueComments = [
        ...comments.map(comment => required(mapGiteaComment(comment, identity, request.url, viewer), invalid('pull request comment'))),
        ...reviews.map(review => mapGiteaReviewBody(review, identity, request.url)).filter(isPresent),
      ].sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
      const patches = splitUnifiedDiff(diff);
      const files = changed.map(file => {
        const mapped = required(mapGiteaChangedFile(file), invalid('changed file'));
        const patch = patches.get(mapped.path);
        if (patch) mapped.patch = patch;
        return mapped;
      });
      if (head) request.headProject = head;
      const access = canDismissReviews(target.raw, request.state);
      const dismissal = access === undefined ? {} : { canDismissReviews: access };
      const context = { identity, project: target.project, changeRequest: request, issueComments, reviewComments,
        ...readReviewContext(reviews, raw.requested_reviewers, identity, request.url), ...dismissal,
        files, diff, ci, ...giteaBranchFlags(target.raw) };
      return commits ? { ...withReferences(context, links), commits: commits.items, commitsComplete: commits.complete } : context;
    },
    async resolveCreateMutation(context, requested, options = {}) {
      if (options.remote !== undefined && options.remote !== context.primaryRemote) throw mismatch('remote does not match the bound primary remote');
      const remote = options.headRemote ?? context.primaryRemote;
      const net = await network(context.directory, requested.project, context.primaryRemote, true);
      const source = remote === context.primaryRemote ? net.primary : (await sourcesFor(context.directory, remote))[0];
      if (!net.targets.some(item => item.project.id === source.project.id)) throw mismatch('head remote is outside the bound repository network');
      return resolve<'resolveCreateMutation'>(context, net.target, { head: requested.head, base: requested.base }, source);
    },
    async resolveChangeRequestMutation(context, requested) {
      const { request, target } = await find(context.directory, requested.number, requested.project, context.primaryRemote);
      requireExpected(requested, request);
      return resolve<'resolveChangeRequestMutation'>(context, target, request);
    },
    async resolveIssueMutation(context, requested) {
      if (requested.head !== undefined || requested.base !== undefined || requested.headSha !== undefined) {
        throw error(`${label} issue target is invalid`, 400, 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT');
      }
      const { target } = await network(context.directory, requested.project, context.primaryRemote);
      const { number } = await issueAt(target.project, requested.number);
      return resolve<'resolveIssueMutation'>(context, target, { number });
    },
    async createChangeRequest({ providerTarget: target, title, body, draft, head, base, expectedTarget }) {
      const data: GiteaQuery = { head: target.sourceRepoId === target.repoId ? head : `${target.sourceOwner}:${head}`,
        base, title: draft ? asDraftTitle(title) : title };
      if (body !== undefined) data.body = body;
      const raw = checkPull(await client.post(`${repoPath(target)}/pulls`, data), target.repoId);
      if (branchRepoId(raw.head) !== target.sourceRepoId) throw new Error(`${label} returned a pull request outside the resolved mutation target`);
      const request = requirePull(raw, projectOfTarget(target));
      requireExpected({ head: expectedTarget.head, base: expectedTarget.base }, request);
      return { number: request.number };
    },
    async reconcileCreateMutation(target, requested) {
      const matches: JsonObject[] = [];
      for (let page = 1; page <= 5; page++) {
        const result = await client.page(`${repoPath(target)}/pulls`, { state: 'all', sort: 'recentupdate' }, { page, limit: 50 });
        for (const raw of result.items) {
          if (object(raw) && field(raw.head, 'ref') === requested.head && field(raw.base, 'ref') === requested.base &&
            branchRepoId(raw.head) === target.sourceRepoId && branchRepoId(raw.base) === target.repoId) matches.push(raw);
        }
        if (!result.hasMore) {
          if (matches.length === 1) return { state: 'succeeded', result: { number: row(matches[0]).number } };
          break;
        }
      }
      return { state: 'outcome-unknown' };
    },
    async updateChangeRequest({ providerTarget: target, title, body, expectedTarget }) {
      const raw = checkPull(await client.patch(itemPath(target), body === undefined ? { title } : { title, body }), target.repoId);
      requireExpected({ number: expectedTarget.number }, requirePull(raw, projectOfTarget(target)));
      return {};
    },
    async updateIssue({ providerTarget: target, title, body, expectedTarget }) {
      const raw = await client.patch(itemPath(target, 'issues'), body === undefined ? { title } : { title, body });
      const issue = requireIssue(raw, projectOfTarget(target));
      requireExpected({ number: expectedTarget.number }, issue);
      if (title !== issue.title || body !== undefined && body !== (issue.body ?? '')) throw new Error(`${label} returned an unexpected issue title or body`);
      return {};
    },
    async mergeChangeRequest({ providerTarget: target, method, expectedTarget: { headSha } }) {
      try { await client.post(`${itemPath(target)}/merge`, headSha ? { Do: method, head_commit_id: headSha } : { Do: method }); }
      catch (cause) {
        const status = upstreamStatusOf(cause);
        if (headSha && (status === 405 || status === 409)) {
          const current = await readTargetPull(target).catch(() => null);
          if (current && field(current.head, 'sha') !== headSha) {
            throw notApplied(error(`${label} pull request headSha changed`, 409, 'SOURCE_CONTROL_MUTATION_TARGET_MISMATCH'));
          }
        }
        throw cause;
      }
      return { merged: (await readTargetPull(target)).merged === true };
    },
    readyChangeRequest: async input => ({ ready: !await editDraft(input, false) }),
    draftChangeRequest: async input => ({ draft: await editDraft(input, true) }),
    async setState({ providerTarget: target, state, kind }) {
      const raw = await client.patch(itemPath(target, 'issues'), { state });
      if (!object(raw) || raw.number !== target.number || raw.state !== state) {
        throw new Error(`${label} returned an unexpected ${kind.startsWith('issue') ? 'issue' : 'pull request'} state`);
      }
      return { state };
    },
    async reconcileStateMutation(target, kind, state) {
      return reconcile<'reconcileStateMutation'>(kind, await client.get(itemPath(target, kind === 'issue-state' ? 'issues' : 'pulls')), state);
    },
    async reconcileIssueUpdate(target, title, body) {
      const issue = await issueAt(projectOfTarget(target), target.number);
      return outcome(issue.title === title && (body === undefined || body === (issue.body ?? '')));
    },
    async reconcileIssueCommentUpdate(target, id, body) {
      const comment = await client.get(commentPath(target, id)).catch(() => null);
      return outcome(object(comment) && comment.body === body);
    },
    async reconcileIssueCommentDelete(target, id) {
      return outcome(await client.get(commentPath(target, id)).then(() => false, cause => upstreamStatusOf(cause) === 404));
    },
    async reconcileChangeRequestMutation(target, kind) {
      if (kind === 'change-request-update') return { state: 'outcome-unknown' };
      return reconcile<'reconcileChangeRequestMutation'>(kind, await currentPull(target));
    },
    async setLabels({ providerTarget: target, labels }) {
      const ids = labels.length ? choices('ids', label, await labelsFor(target), labels) : [];
      collection(await client.put(`${itemPath(target, 'issues')}/labels`, { labels: ids }), invalid('label list'));
      return {};
    },
    async setReviewers({ providerTarget: target, reviewers: wanted }) {
      const current = (await readTargetPull(target)).requested_reviewers;
      const users = await repoUsers(target);
      const { add, remove } = reviewers(label, current, users, wanted, null, SUBMITTED_REVIEW_STATES);
      if (remove.length) reviewers(label, current, users, wanted, await readReviews(reviewsPath(target)), SUBMITTED_REVIEW_STATES);
      const path = `${itemPath(target)}/requested_reviewers`;
      if (add.length) await client.post(path, { reviewers: add });
      if (remove.length) await client.delete(path, { reviewers: remove });
      return {};
    },
    async reconcileSetMutation(target, kind, names) {
      return reconcile<'reconcileSetMutation'>(kind, await client.get(itemPath(target, kind === 'issue-labels' ? 'issues' : 'pulls')), names);
    },
    async comment({ providerTarget: target, body }) {
      checkId(await client.post(`${itemPath(target, 'issues')}/comments`, { body }), 'comment');
      return {};
    },
    async updateIssueComment(input) {
      const raw = await client.patch(await checkComment(input), { body: input.body });
      if (!object(raw) || raw.body !== input.body) throw new Error(`${label} returned an unexpected comment body`);
      return {};
    },
    async deleteIssueComment(input) {
      const path = await checkComment(input);
      await client.delete(path);
      try { await client.get(path); }
      catch (cause) { if (upstreamStatusOf(cause) === 404) return {}; throw cause; }
      throw new Error(`${label} kept a comment it was asked to delete`);
    },
    async reviewChangeRequest(input) {
      const target = input.providerTarget;
      if (field((await readTargetPull(target)).head, 'sha') !== input.expectedTarget.headSha) {
        throw error(`${label} pull request headSha changed`, 409, 'SOURCE_CONTROL_MUTATION_TARGET_MISMATCH');
      }
      const draft = await pending(target);
      const path = reviewsPath(target);
      checkId(await client.post(draft ? `${path}/${draft.id}` : path, payload(input, draft)), 'review');
      return { commented: input.body !== undefined };
    },
    ...giteaReviewMethods(client, reviewsPath),
    async reviewState(directory, number, project, remote) {
      const { target, raw } = await find(directory, number, project, remote);
      const path = `${repoPath(target.project)}/pulls/${number}/reviews`;
      const [reviews, viewer] = await Promise.all([readReviews(path), readCurrentLogin()]);
      const draft = pendingFor(reviews, viewer);
      const published = reviews.filter(review => field(review, 'state') !== 'PENDING' && Number(field(review, 'comments_count')) > 0 && field(review, 'stale') !== true);
      const load = (review: Input) => readComments(`${path}/${row(review).id}`, true);
      const [comments, ...others] = await Promise.all([draft ? load(draft) : [], ...published.map(load)]);
      return threads(raw, viewer, draft, comments, others.flat());
    },
    async addReviewComment(input) {
      checkId(await client.post(reviewsPath(input.providerTarget), payload(input)), 'review comment');
      return {};
    },
    async updateReviewComment({ providerTarget: target, commentId, body }) {
      if (!isPlainObject(await client.patch(await draftPath(target, commentId), { body }))) {
        throw error(`This ${label} version cannot edit a review comment`, 422);
      }
      return {};
    },
    async deleteReviewComment({ providerTarget: target, commentId }) {
      await client.delete(await draftPath(target, commentId));
      if (await hasDraft(target, commentId)) throw error(`This ${label} version cannot remove one review comment; discard the review instead`, 422);
      return {};
    },
    async discardReview({ providerTarget: target }) {
      const draft = await pending(target);
      if (!draft) throw error('There is no review draft on this pull request', 409);
      await client.delete(`${reviewsPath(target)}/${draft.id}`);
      return {};
    },
  };
};
