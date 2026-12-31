import { binding } from './native.js';
import { isPlainObject, isString } from './lib/gitlab/validation.js';
import { mapGitLabIssue, mapGitLabMergeRequest, mapGitLabProject, type GitLabMappedProject } from './lib/gitlab/mappers.js';
import { resolveGitLabProjectsFromDirectory } from './lib/gitlab/repo.js';
import { changeRequestNetworkTarget } from './lib/source-control/repository-network.js';
import { upstreamStatusOf } from './lib/source-control/mutation-classification.js';
import type { SourceControlProjectRef, SourceControlMutationTarget } from '@openchamber/sdk';
import type { GitLabResourceOptions } from '../contracts/lib/gitlab/resources.js';
import type { JsonObject, JsonValue } from './lib/shared/json-values.js';

export type Create = typeof import('../contracts/lib/gitlab/resources.js').createGitLabResourceService;
export type Service = ReturnType<Create>;
export type Args<K extends keyof Service> = Parameters<Service[K]>;
export type Result<K extends keyof Service> = Awaited<ReturnType<Service[K]>>;
export type Reply = Awaited<ReturnType<GitLabResourceOptions['client']['Projects']['show']>>;
export type Project = { raw: JsonObject & { id: number }; project: GitLabMappedProject };
type Selector = Args<'listLabels'>[1];
type Reads = NonNullable<Args<'changeRequestPatch'>[2]>;
type Coordinates = NonNullable<Args<'mergeChangeRequest'>[0]['expectedTarget']>;
type ProviderTarget = Args<'mergeChangeRequest' | 'createChangeRequest'>[0]['providerTarget'];
type Page = { maxPages: number; perPage: number; showExpanded: true };
export const validate = binding<{
  (kind: 'project', raw: Reply, strict: boolean): Project['raw'];
  (kind: 'drafts', raw: Reply): (JsonObject & { id: number; note: string })[];
  (kind: 'jobs', raw: Reply): JsonObject[] | null;
  (kind: string, raw: Reply | undefined, target?: number | boolean, type?: string | boolean): void;
}>('forges.labValidate');
const response = binding<{
  (raw: Reply, request: Coordinates, provider: ProviderTarget, expected?: Coordinates): void;
  (raw: null, request: Coordinates, provider: null, expected: Coordinates | undefined,
    context: Args<'resolveCreateMutation'>[0], project: SourceControlProjectRef): SourceControlMutationTarget;
}>('forges.labResponse');
const notFound = binding<(...args: Parameters<typeof upstreamStatusOf>) => boolean>('forges.labReadError');
const filter = binding<(options: Reads, issues: boolean) => {
  state: string; scope: string; reviewerUsername?: string; labels?: string;
}>('forges.labFilter');
export const obj = (raw: Reply | undefined): JsonObject | undefined => isPlainObject(raw) ? raw : undefined;
export const integer = (value: JsonValue | undefined): value is number => Number.isInteger(value);
export const required = <T>(value: T | null | undefined, kind: string): T => {
  if (!value) throw new Error(`GitLab returned an invalid ${kind}`);
  return value;
};
export const pageOf = (reply: Reply): { items: JsonValue[] | null; hasMore: boolean } => {
  const raw = obj(reply);
  return raw && Array.isArray(raw.data) ? { items: raw.data, hasMore: Boolean(obj(raw.paginationInfo)?.next) }
    : { items: null, hasMore: false };
};
export async function collection(load: (options: Page) => Promise<Reply>, what: string, perPage = 100) {
  const page = pageOf(await load({ maxPages: Math.ceil(2000 / perPage), perPage, showExpanded: true }));
  if (page.hasMore) throw new Error(`GitLab ${what} than OpenChamber reads`);
  return page.items;
}
const matches = ({ project }: Project, selector: Selector) => !selector ||
  (project.owner.toLowerCase() === selector.owner.toLowerCase() && project.name.toLowerCase() === selector.name.toLowerCase());
const outside = (kind: string) => Object.assign(new Error(`GitLab ${kind} is outside the bound repository network`), { status: 404 });

export interface Lab {
  client: GitLabResourceOptions['client'];
  download: GitLabResourceOptions['download'];
  identity: { provider: string; instance: string };
  strict: boolean;
  capabilities(note: JsonValue): { canUpdate: boolean; canDelete: boolean };
  showProject(path: JsonValue | undefined, remote?: string): Promise<Project>;
  sources(directory: string, remote?: string): Promise<[Project, ...Project[]]>;
  expand(initial: Project[], complete?: boolean): Promise<Project[]>;
  network(directory: string, selector?: Selector, remote?: string, options?: Reads): Promise<{ primary: Project; targets: Project[]; target: Project }>;
  find(directory: string, number: number, selector?: Selector, options?: Reads): Promise<{ target: Project; raw: Reply }>;
  request<P extends SourceControlProjectRef>(raw: Reply, project: P, ids?: boolean, mutation?: boolean): NonNullable<ReturnType<typeof mapGitLabMergeRequest<P>>>;
  mutation: Lab['request'];
  issue<P extends SourceControlProjectRef>(raw: Reply, project: P, check?: boolean): NonNullable<ReturnType<typeof mapGitLabIssue<P>>>;
  confirm<P extends SourceControlProjectRef>(raw: Reply, project: P, provider: ProviderTarget, expected?: Coordinates): NonNullable<ReturnType<typeof mapGitLabMergeRequest<P>>>;
  targetOf(context: Args<'resolveCreateMutation'>[0], project: SourceControlProjectRef, coords: Coordinates, expected?: Coordinates): SourceControlMutationTarget;
  filters(options: NonNullable<Args<'listIssues'>[1]>, issues: boolean): Promise<ReturnType<typeof filter>>;
  list(projectId: string, state: string, sourceBranch?: string, options?: ReturnType<typeof filter>, page?: number, search?: string): Promise<Reply>;
  rows(payload: Reply | undefined, kind: string): JsonValue[];
  requests(payload: Reply, project: SourceControlProjectRef): JsonValue[];
  diffs(id: string, n: number): Promise<JsonValue[] | null>;
  discussions(id: string, n: number): Promise<JsonValue[] | null>;
}
export function labService({ origin, client, download, resolveProjects = resolveGitLabProjectsFromDirectory,
  canonicalReads: strict = false, providerUserId = '' }: GitLabResourceOptions): Lab {
  const identity = { provider: 'gitlab', instance: origin };
  const uid = isString(providerUserId) ? Number(providerUserId.slice(providerUserId.lastIndexOf('#') + 1)) : null;
  const capabilities = (note: JsonValue) => {
    const mine = Number.isSafeInteger(uid) && obj(obj(note)?.author)?.id === uid;
    return { canUpdate: mine, canDelete: mine };
  };
  const showProject = async (path: JsonValue | undefined, remote?: string): Promise<Project> => {
    const raw = validate('project', await client.Projects.show(path), strict);
    return { raw, project: required(mapGitLabProject(raw, identity, remote), 'project') };
  };
  const sources = async (directory: string, remote?: string): Promise<[Project, ...Project[]]> => {
    const resolved = strict ? await resolveProjects(directory, origin, remote, { exactRemote: true })
      : await resolveProjects(directory, origin, remote);
    const unique = new Map<string, Project>();
    for (const candidate of resolved.projects) {
      const item = await showProject(candidate.projectPath, candidate.remoteName);
      if (!unique.has(item.project.id)) unique.set(item.project.id, item);
    }
    const [first, ...others] = unique.values();
    if (!first) throw new Error('No GitLab project found for the repository remotes');
    return [first, ...others];
  };
  const expand = async (initial: Project[], complete = false) => {
    const targets = [...initial];
    for (const item of initial) {
      const id = obj(item.raw.forked_from_project)?.id;
      if (!integer(id) || targets.some(target => target.raw.id === id)) continue;
      try { targets.push(await showProject(id)); }
      catch (error) { if (complete || upstreamStatusOf(error) === 401) throw error; }
    }
    return targets;
  };
  const network = async (directory: string, selector?: Selector, remote?: string, options: Reads = {}) => {
    if (selector && options.linked) {
      const target = await showProject(`${selector.owner}/${selector.name}`);
      return { primary: target, targets: [target], target };
    }
    const [primary] = await sources(directory, remote);
    const targets = await expand([primary], Boolean(selector || options.requireComplete));
    const target = targets.find(item => matches(item, selector));
    if (!target) throw outside('project');
    return { primary, targets, target };
  };
  const find = async (directory: string, number: number, selector?: Selector, options: Reads = {}) => {
    const constrained = options.constrainToPrimary;
    if (selector && (!constrained || options.linked)) {
      const target = await showProject(`${selector.owner}/${selector.name}`);
      return { target, raw: await client.MergeRequests.show(target.project.id, number) };
    }
    const projects = await sources(directory, constrained ? options.remote : undefined);
    const targets = await expand(constrained ? [projects[0]] : projects, constrained && strict);
    const candidates = targets.filter(item => matches(item, selector));
    if (!candidates.length) throw outside('project');
    for (const target of candidates) {
      try {
        const raw = await client.MergeRequests.show(target.project.id, number);
        if (constrained && options.requireNetwork &&
          changeRequestNetworkTarget(targets, obj(raw)?.target_project_id, (item, id) => item.raw.id === id) !== target) throw outside('merge request');
        return { target, raw };
      } catch (error) { if (!notFound(error)) throw error; }
    }
    throw new Error(`GitLab merge request !${number} was not found`);
  };
  const issue = <P extends SourceControlProjectRef>(raw: Reply, project: P, check = true) => {
    const mapped = required(mapGitLabIssue(obj(raw), identity, project), 'issue');
    if (check) validate('issue', raw);
    return mapped;
  };
  const request = <P extends SourceControlProjectRef>(raw: Reply, project: P, ids = false, mutation = false) => {
    const mapped = required(mapGitLabMergeRequest(obj(raw), identity, project), 'merge request');
    if (strict || ids || mutation) validate('merge request', raw, ids, mutation);
    return mapped;
  };
  const mutation = <P extends SourceControlProjectRef>(raw: Reply, project: P) => request(raw, project, true, true);
  const confirm = <P extends SourceControlProjectRef>(raw: Reply, project: P, provider: ProviderTarget, expected?: Coordinates) => {
    const mapped = mutation(raw, project);
    response(raw, mapped, provider, expected);
    return mapped;
  };
  const targetOf = (context: Args<'resolveCreateMutation'>[0], project: SourceControlProjectRef, coords: Coordinates, expected?: Coordinates) =>
    response(null, coords, null, expected, context, project);
  let username: Promise<string> | undefined;
  const filters = async (options: NonNullable<Args<'listIssues'>[1]>, issues: boolean) => {
    const query = filter(options, issues);
    if ('reviewerUsername' in query) {
      username ??= client.Users.showCurrentUser().then(value => {
        const name = obj(value)?.username;
        if (!isString(name) || !name.trim()) throw new Error('GitLab returned an invalid current user');
        return name;
      });
      query.reviewerUsername = await username;
    }
    return query;
  };
  const list = (projectId: string, state: string, sourceBranch?: string, options?: ReturnType<typeof filter>, page = 1, search?: string) => {
    const query = { projectId, scope: options?.scope ?? 'all', reviewerUsername: options?.reviewerUsername,
      maxPages: 1, perPage: options ? 20 : 100, page, state, sourceBranch, search, showExpanded: options ? true : undefined,
      withLabelsDetails: true, orderBy: 'updated_at', sort: 'desc' };
    if (options?.labels) Object.assign(query, { labels: options.labels });
    return client.MergeRequests.all(query);
  };
  const rows = (payload: Reply | undefined, kind: string): JsonValue[] => {
    if (Array.isArray(payload)) return payload;
    if (strict) throw new Error(`GitLab returned an invalid ${kind} list`);
    return [];
  };
  const requests = (payload: Reply, project: SourceControlProjectRef) => {
    const items = rows(payload, 'merge request');
    if (strict) for (const item of items) request(item, project, true);
    return items;
  };
  const diffs = (id: string, n: number) => collection(page => client.MergeRequests.allDiffs(id, n, page),
    'merge request has more changed files', 30);
  const discussions = (id: string, n: number) => collection(page => client.MergeRequestDiscussions.all(id, n, page),
    'merge request has more threads');
  return { client, download, identity, strict, capabilities, showProject, sources, expand, network, find, request, mutation,
    issue, confirm, targetOf, filters, list, rows, requests, diffs, discussions };
}
