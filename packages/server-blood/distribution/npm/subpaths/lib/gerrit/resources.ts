import { binding } from '../../native.js';
import { isPlainObject, isPresent, isString } from '../shared/guards.js';
import { mapLimited } from '../shared/map-limited.js';
import { documentDataUrl } from '../source-control/document-versions.js';
import { joinProjectPath } from '../source-control/project-path.js';
import { readLocalRevision as local, readUpstreamBranch as upstream } from './local-revision.js';
import { resolveGerritProjectsFromDirectory } from './repo.js';
import { changePath, changeState, diffOfPatch, gerritTimestamp, liveChangeSummary, mapGerritChange, mapGerritFiles,
  mapGerritInlineComment, mapGerritMessage, mapGerritProject, mapGerritRelatedStack, mapGerritRevisions, mapGerritReviewerStates,
  mapGerritSubmitRequirements, mapGerritUser, mapGerritVoteLabels, splitUnifiedDiff } from './mappers.js';
import type { GerritIdentity, GerritJson, GerritProject } from '../../../contracts/lib/gerrit/contracts.js';
import type { GerritChangeContext, GerritResourceOptions } from '../../../contracts/lib/gerrit/resources.js';
export type { GerritChangeContext, GerritResourceOptions };
export type { GerritResourceClient } from '../../../contracts/lib/gerrit/resources.js';
type Api = typeof import('../../../contracts/lib/gerrit/resources.js');
type Service = ReturnType<Api['createGerritResourceService']>;
type Params<K extends keyof Service> = Parameters<Service[K]>;
type Result<K extends keyof Service> = Awaited<ReturnType<Service[K]>>;
type Row = Parameters<Api['selectChangeForBranch']>[0][number];
type Target = Params<'reconcileReviewers'>[0];
type Selector = Params<'findChangeRequest'>[2];
type Resolve = 'resolveChangeRequestMutation';
type Found = Result<'findChangeRequest'> & { primary: { project: string } };
type ThreadOptions = Target & { identity: GerritIdentity; reviewThreads: GerritResourceOptions['reviewThreads'] };
type Reconcile = 'reconcileStateMutation' | 'reconcileReviewers' | 'reconcileChangeRequestMutation';
const chronological = (a: Row, b: Row) => String(a.updated).localeCompare(String(b.updated));
export const selectChangeForBranch: Api['selectChangeForBranch'] = binding<Api['selectChangeForBranch']>('forges.gerritSelect');
const query = binding<(project: string, options: NonNullable<Params<'listChangeRequests'>[1]>) => string>('forges.gerritQuery');
const revision = binding<(raw: Row, sha?: string | null) => string>('forges.gerritRevision');
const resolve = binding<(...args: [...Params<Resolve>, Found]) => Result<Resolve>>('forges.gerritResolve');
const threads = binding<(raw: Row, drafts: Row, published: GerritJson, self: GerritJson, options: ThreadOptions,
  compare: typeof chronological) => Result<'reviewState'>>('forges.gerritThreads');
const review = binding<(raw: Row, input: Params<'submit' | 'vote' | 'replyToThread' | 'addReviewComment'>[0],
  mode: 'check' | 'draft' | 'vote' | 'reply', comments?: GerritJson, compare?: typeof chronological) => Row>('forges.gerritReview');
const result = binding<<K extends Reconcile | 'diff'>(raw: Row, kind: string, wanted?: string | string[],
  state?: typeof changeState) => K extends Reconcile ? Result<K> : { add: string[]; remove: string[] }>('forges.gerritResult');
const status = binding<typeof import('../source-control/mutation-classification.js').upstreamStatusOf>('forges.teaStatus');
const current = ['CURRENT_REVISION', 'LABELS', 'DETAILED_ACCOUNTS'];
const all = ['ALL_REVISIONS'];
const detailed = ['ALL_REVISIONS', 'CURRENT_COMMIT', 'LABELS', 'DETAILED_LABELS', 'DETAILED_ACCOUNTS', 'MESSAGES', 'SUBMITTABLE', 'SUBMIT_REQUIREMENTS'];
const enc = encodeURIComponent;
const pathOf = (target: Target) => changePath(target.project, target.number);
const row = (value: GerritJson | undefined): value is Row => isPlainObject(value);
const field = (value: GerritJson | undefined, key: string) => row(value) ? value[key] : undefined;
const list = (value: GerritJson | undefined): GerritJson[] => Array.isArray(value) ? value : [];
const required = <T>(value: T | null, kind: string) => {
  if (!value) throw new Error(`Gerrit returned an invalid ${kind}`);
  return value;
};
const missing = (message: string) => Object.assign(new Error(message), { status: 404 });
const optional = async <T>(read: () => Promise<T>) => {
  try { return await read(); }
  catch (cause) { if (status(cause) === 401) throw cause; return undefined; }
};
const checkError = (response: GerritJson) => {
  const message = field(response, 'error');
  if (isString(message) && message) throw Object.assign(new Error(message), { status: 400 });
};
const checkReview = (response: GerritJson, inspect = true) => {
  if (!row(response)) throw new Error('Gerrit returned an invalid review result');
  if (inspect) checkError(response);
};

export const createGerritResourceService: Api['createGerritResourceService'] = ({ origin, client,
  reviewThreads = { start: false, reply: false, resolve: false }, resolveProjects = resolveGerritProjectsFromDirectory,
  readLocalRevision = local, readUpstreamBranch = upstream }) => {
  const identity = { provider: 'gerrit', instance: origin };
  const bound = async (directory: string, remote?: string, selector?: Selector, linked = false) => {
    if (linked && selector) {
      const { owner, name } = selector;
      const project = joinProjectPath(owner, name);
      return { owner, name, project, repoPath: project, url: `${origin}/admin/repos/${project}`, remoteName: remote ?? '' };
    }
    const [primary] = (await resolveProjects(directory, origin, remote)).repos;
    if (!primary) throw new Error('No Gerrit project found for the repository remotes');
    if (selector && joinProjectPath(selector.owner, selector.name) !== primary.project) throw missing('Gerrit project is outside the bound project');
    return primary;
  };
  const projectOf = (primary: Awaited<ReturnType<typeof bound>>, defaultBranch?: string | null) =>
    required(mapGerritProject(primary.project, identity, { remoteName: primary.remoteName, defaultBranch }), 'project');
  const change = (raw: GerritJson, project: GerritProject) => required(mapGerritChange(raw, identity, project), 'change');
  const read = async (target: Target, o = current) => {
    const raw = await client.get(pathOf(target), { o });
    if (!row(raw) || raw._number !== target.number) throw new Error('Gerrit returned another change');
    if (raw.project !== target.project) throw missing(`Gerrit change ${target.number} is not in ${target.project}`);
    return raw;
  };
  const find = async (directory: string, number: number, selector: Selector, remote?: string, o = all, linked = false) => {
    const primary = await bound(directory, remote, selector, linked);
    const project = projectOf(primary);
    const raw = await read({ project: primary.project, number }, o);
    return { primary, project, raw, request: change(raw, project) };
  };
  const stack = (project: string, number: number, base: string) => optional(async () => mapGerritRelatedStack(
    await client.get(`${changePath(project, number)}/revisions/current/related`), { origin, project, base }));
  const drafts = async (target: Target) => {
    const raw = await client.get(`${pathOf(target)}/drafts`);
    if (!row(raw)) throw new Error('Gerrit returned invalid draft comments');
    return raw;
  };
  const draftPath = (target: Target, item: GerritJson) =>
    `${pathOf(target)}/revisions/${field(item, 'patch_set')}/drafts/${enc(String(field(item, 'id')))}`;
  const ownDraft = async (target: Target, id: string) => {
    const item = Object.values(await drafts(target)).flat().find(comment => field(comment, 'id') === id);
    if (!item) throw Object.assign(new Error('Review comment is not a draft of yours on this change'),
      { code: 'SOURCE_CONTROL_MUTATION_TARGET_INVALID', status: 409 });
    return draftPath(target, item);
  };
  return {
    async changeRequestStatus(directory, branch, remote) {
      const primary = await bound(directory, remote);
      const head = await optional(() => client.get(`/projects/${enc(primary.project)}/HEAD`));
      const defaultBranch = isString(head) && head.startsWith('refs/heads/') ? head.slice(11) : null;
      const project = projectOf(primary, defaultBranch);
      const base = { identity, project, branch, resolvedRemoteName: primary.remoteName ?? null, defaultBranch };
      const { sha, changeId } = await readLocalRevision(directory, branch);
      if (!changeId) return { ...base, changeRequest: null, localRevision: { sha, changeId: null, uploadedAs: null } };
      const answer = await client.get('/changes/', { q: `change:${changeId} project:${primary.project}`,
        o: ['ALL_REVISIONS', 'LABELS', 'SUBMITTABLE', 'DETAILED_ACCOUNTS'], n: 10 });
      if (!Array.isArray(answer)) throw new Error('Gerrit returned an invalid change list');
      const candidates = answer.filter((item): item is Row => row(item) && item.project === primary.project && item.change_id === changeId);
      const upstreamBranch = await readUpstreamBranch(directory, branch, primary.remoteName).catch(() => null);
      const selected = selectChangeForBranch(candidates, { upstreamBranch, defaultBranch });
      if (!selected) return { ...base, changeRequest: null, localRevision: { sha, changeId, uploadedAs: null } };
      const request = change(selected, project);
      const uploaded = sha === null ? null : field(field(selected.revisions, sha), '_number');
      const uploadedAs = Number.isInteger(uploaded) ? Number(uploaded) : null;
      const value: Extract<Result<'changeRequestStatus'>, { changeRequest: NonNullable<typeof request> }> = {
        ...base, changeRequest: request, ci: null, canMerge: request.state === 'open' && request.mergeable === true,
        localRevision: { sha, changeId, uploadedAs },
      };
      if (request.state === 'open') {
        const related = await stack(primary.project, request.number, request.base);
        if (related !== undefined) value.stack = related;
      }
      return value;
    },
    async listChangeRequests(directory, options = {}) {
      const page = options.page ?? 1;
      const primary = await bound(directory, options.remote);
      const project = projectOf(primary);
      const { items, hasMore } = await client.page('/changes/', { q: query(primary.project, options),
        o: ['CURRENT_REVISION', 'LABELS', 'SUBMITTABLE', 'DETAILED_ACCOUNTS'] }, { start: (page - 1) * 20, limit: 20 });
      return { items: items.map(item => change(item, project)), page, hasMore };
    },
    async changeRequestContext(directory, number, options = {}) {
      const { primary, project, raw, request } = await find(directory, number, options.project, options.remote, detailed, options.linked);
      const sha = revision(raw, options.revision);
      const path = changePath(primary.project, number);
      const [files, patch, inline, related] = await Promise.all([
        options.includeDiff ? client.get(`${path}/revisions/${sha}/files/`) : {},
        options.includeDiff ? client.base64(`${path}/revisions/${sha}/patch`) : null,
        client.get(`${path}/comments`), request.state === 'open' ? stack(primary.project, number, request.base) : null,
      ]);
      const diff = patch ? diffOfPatch(patch.toString('utf8')) : '';
      const patches = splitUnifiedDiff(diff);
      const changed = required(mapGerritFiles(files), 'file list').map(file => {
        const patch = patches.get(file.path);
        return patch ? { ...file, patch } : file;
      });
      const issueComments = list(raw.messages).map(message => required(mapGerritMessage(message, identity, request.url), 'change message'));
      const reviewComments = Object.entries(row(inline) ? inline : {}).flatMap(([file, entries]) =>
        list(entries).map(entry => mapGerritInlineComment(file, entry, identity, request.url)).filter(isPresent));
      const context: GerritChangeContext = { identity, project, changeRequest: request, issueComments, reviewComments, files: changed, diff,
        ci: null, voteLabels: mapGerritVoteLabels(raw, identity), submitRequirements: mapGerritSubmitRequirements(raw), revisions: mapGerritRevisions(raw, identity) };
      const states = mapGerritReviewerStates(raw, identity);
      if (states !== undefined) context.reviewerStates = states;
      if (related !== undefined) context.stack = related;
      if (!options.includeTimeline) return context;
      const commit = field(field(raw.revisions, String(raw.current_revision)), 'commit');
      const author = field(field(commit, 'author'), 'name');
      return { ...context, commits: row(commit) ? [{ sha: raw.current_revision,
        headline: isString(commit.subject) ? commit.subject : request.title, authorName: isString(author) ? author : null,
        committedAt: gerritTimestamp(field(commit.committer, 'date')), url: request.url }] : [], commitsComplete: true,
        reviewers: list(field(raw.reviewers, 'REVIEWER')).map(user => mapGerritUser(user, identity)).filter(isPresent) };
    },
    async projectUpstream(directory, remote) {
      await bound(directory, remote);
      return { identity, isFork: false, upstream: null };
    },
    async projectBranches(directory, selector, remote) {
      const { project } = await bound(directory, remote, selector);
      const names: string[] = [];
      for (let start = 0; start < 2000; start += 500) {
        const page = await client.page(`/projects/${enc(project)}/branches/`, {}, { start, limit: 500, changes: false });
        for (const branch of page.items) {
          const ref = field(branch, 'ref');
          if (!isString(ref)) throw new Error('Gerrit returned an invalid branch');
          if (ref.startsWith('refs/heads/')) names.push(ref.slice(11));
        }
        if (!page.hasMore) return names;
      }
      throw new Error('Gerrit project has more branches than OpenChamber reads');
    },
    async listReviewerCandidates(directory, selector, remote) {
      const { project } = await bound(directory, remote, selector);
      const rows = await client.get('/changes/', { q: `project:${project}`, o: ['LABELS', 'DETAILED_ACCOUNTS'], n: 25 });
      if (!Array.isArray(rows)) throw new Error('Gerrit returned an invalid change list');
      const users = new Map<string, Result<'listReviewerCandidates'>[number]>();
      for (const raw of rows) {
        for (const account of [field(raw, 'owner'), ...list(field(field(raw, 'reviewers'), 'REVIEWER'))]) {
          const user = mapGerritUser(account, identity);
          if (!user || users.has(user.id)) continue;
          const entry = { id: user.id, login: user.username };
          users.set(user.id, user.avatarUrl ? { ...entry, avatarUrl: user.avatarUrl } : entry);
        }
      }
      return [...users.values()];
    },
    async changeRequestPatch(directory, number, { project, remote, revision: sha, linked } = {}) {
      const { primary, raw } = await find(directory, number, project, remote, all, linked);
      const bytes = await client.base64(`${changePath(primary.project, number)}/revisions/${revision(raw, sha)}/patch`);
      return { patch: diffOfPatch(bytes.toString('utf8')), meta: { owner: primary.owner, repo: primary.name, number } };
    },
    async changeRequestFileContents(directory, number, { project, remote, path, previousPath, status, revision: requested, binary, linked }) {
      const { primary, raw } = await find(directory, number, project, remote, all, linked);
      const sha = revision(raw, requested);
      const file = async (name: string, parent: boolean) => {
        const content = await client.base64(`${changePath(primary.project, number)}/revisions/${sha}/files/${enc(name)}/content`, parent ? { parent: 1 } : undefined);
        if (binary) return documentDataUrl(content);
        if (content.length > 5242880) throw Object.assign(new Error('This file is too large to show in full'), { status: 413, code: 'file-too-large' });
        return content.toString('utf8');
      };
      const [original, modified] = await Promise.all([status === 'A' || path === '/COMMIT_MSG' ? '' : file(previousPath || path, true),
        status === 'D' ? '' : file(path, false)]);
      return { original, modified };
    },
    async liveSummaries({ refs = [] }) {
      const summaries = await mapLimited(refs, 4, ref => optional(async () => ref ? liveChangeSummary(ref,
        await client.get(changePath(joinProjectPath(ref.owner, ref.repo), ref.number), { o: ['CURRENT_REVISION', 'SUBMITTABLE'] })) : null));
      return { summaries: summaries.filter(isPresent), issueSummaries: [] };
    },
    async findChangeRequest(directory, number, selector, remote) {
      const { project, raw, request } = await find(directory, number, selector, remote);
      return { project, raw, request };
    },
    async resolveChangeRequestMutation(context, expected) {
      return resolve(context, expected, await find(context.directory, expected.number, expected.project, context.primaryRemote, current));
    },
    async submit(input) {
      review(await read(input.providerTarget), input, 'check');
      return { merged: field(await client.post(`${pathOf(input.providerTarget)}/submit`, {}), 'status') === 'MERGED' };
    },
    async ready({ providerTarget }) {
      if ((await read(providerTarget)).work_in_progress === true) await client.post(`${pathOf(providerTarget)}/ready`, {});
      return { ready: true };
    },
    async draft({ providerTarget }) {
      if ((await read(providerTarget)).work_in_progress !== true) await client.post(`${pathOf(providerTarget)}/wip`, {});
      return { draft: true };
    },
    async setState({ providerTarget, state }) {
      const raw = await client.post(`${pathOf(providerTarget)}/${state === 'closed' ? 'abandon' : 'restore'}`, {});
      if (!row(raw) || raw._number !== providerTarget.number || changeState(raw.status) !== state) throw new Error('Gerrit returned an unexpected change state');
      return { state };
    },
    reconcileChangeRequestMutation: async (target, kind) => result<'reconcileChangeRequestMutation'>(await read(target), kind),
    reconcileStateMutation: async (target, state) => result<'reconcileStateMutation'>(await read(target), 'state', state, changeState),
    async setReviewers({ providerTarget, reviewers }) {
      const { add, remove } = result<'diff'>(await read(providerTarget), 'diff', reviewers);
      const path = `${pathOf(providerTarget)}/reviewers`;
      for (const reviewer of add) checkError(await client.post(path, { reviewer }));
      for (const id of remove) await client.post(`${path}/${enc(id)}/delete`, {});
      return {};
    },
    reconcileReviewers: async (target, names) => result<'reconcileReviewers'>(await read(target), 'reviewers', names),
    async reviewState(directory, number, project, remote) {
      const { primary, raw } = await find(directory, number, project, remote, current);
      const target = { project: primary.project, number };
      const [mine, published, self] = await Promise.all([drafts(target), client.get(`${pathOf(target)}/comments`), client.get('/accounts/self')]);
      return threads(raw, mine, published, self, { ...target, identity, reviewThreads }, chronological);
    },
    async replyToThread(input) {
      const raw = await read(input.providerTarget);
      review(raw, input, 'check');
      const path = pathOf(input.providerTarget);
      const payload = review(raw, input, 'reply', await client.get(`${path}/comments`), chronological);
      checkReview(await client.post(`${path}/revisions/${input.expectedTarget.headSha}/review`, payload));
      return {};
    },
    async addReviewComment(input) {
      const payload = review(await read(input.providerTarget), input, 'draft');
      const response = await client.put(`${pathOf(input.providerTarget)}/revisions/${input.expectedTarget.headSha}/drafts`, payload);
      if (!isString(field(response, 'id'))) throw new Error('Gerrit returned an invalid draft comment');
      return {};
    },
    async updateReviewComment({ providerTarget, commentId, body }) {
      await client.put(await ownDraft(providerTarget, commentId), { message: body });
      return {};
    },
    async deleteReviewComment({ providerTarget, commentId }) {
      await client.delete(await ownDraft(providerTarget, commentId));
      return {};
    },
    async discardReview({ providerTarget }) {
      for (const draft of Object.values(await drafts(providerTarget)).flat()) {
        if (draft === null) throw new TypeError("Cannot read properties of null (reading 'patch_set')");
        await client.delete(draftPath(providerTarget, draft));
      }
      return {};
    },
    async comment({ providerTarget, body }) {
      checkReview(await client.post(`${pathOf(providerTarget)}/revisions/current/review`, { message: body }), false);
      return {};
    },
    async vote(input) {
      const payload = review(await read(input.providerTarget), input, 'vote');
      if (!Object.keys(input.votes).length && input.body === undefined &&
        !Object.values(await drafts(input.providerTarget)).some(rows => Array.isArray(rows) && rows.length)) {
        throw Object.assign(new Error('A review with no comments needs text'), { status: 422 });
      }
      checkReview(await client.post(`${pathOf(input.providerTarget)}/revisions/${input.expectedTarget.headSha}/review`, payload));
      return { commented: input.body !== undefined };
    },
  };
};
