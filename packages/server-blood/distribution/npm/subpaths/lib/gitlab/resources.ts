import { binding } from '../../native.js';
import { collection, integer, labService, obj, pageOf, required, validate, type Create, type Project, type Reply } from '../../lab-service.js';
import { labContext } from '../../lab-context.js';
import { labReviews } from '../../lab-reviews.js';
import { labWrites } from '../../lab-writes.js';
import { upstreamStatusOf } from '../source-control/mutation-classification.js';
import { documentDataUrl } from '../source-control/document-versions.js';
import { mapLimited } from '../shared/map-limited.js';
import { mapGitLabIssue, mapGitLabNote, mapGitLabUser } from './mappers.js';
import { isPresent, isString } from './validation.js';
import { gitlabItemFlags } from './item-writes.js';
import { withIssueReferences } from './references.js';
import { liveIssueSummary, liveMergeRequestSummary } from './live-summaries.js';
import { gitPatchForDiff } from './diff-patch.js';
import type { JsonObject, JsonValue } from '../../../contracts/lib/shared/json-values.js';
export type { GitLabResourceOptions } from '../../../contracts/lib/gitlab/resources.js';

const detailsOf = binding<(jobs: Reply, notes: Reply) => {
  failedChecks: string[]; recentActivity: Array<{ author: string; at: string }>;
}>('forges.labDetails');
const optional = async <T>(load: () => Promise<T>) => {
  try { return await load(); }
  catch (error) { if (upstreamStatusOf(error) === 401) throw error; return null; }
};
export const createGitLabResourceService: Create = options => {
  const lab = labService(options);
  const { client, identity, sources, expand, network, download, filters, list, requests, request, rows, strict,
    find, issue, diffs, showProject, capabilities } = lab;
  const reviews = labReviews(lab);
  const { ci, context } = labContext(lab, reviews.permissions);
  const details = async (path: string, raw?: JsonObject) => {
    const pipeline = obj(raw?.head_pipeline);
    const [jobs, notes] = await Promise.all([
      raw?.state === 'opened' && integer(pipeline?.id) && pipeline.status === 'failed'
        ? client.Jobs.all(integer(pipeline.project_id) ? pipeline.project_id : path,
          { pipelineId: pipeline.id, scope: 'failed', maxPages: 1, perPage: 100 }).catch(() => []) : [],
      client.MergeRequestNotes.all(path, raw?.iid, { sort: 'desc', orderBy: 'created_at', maxPages: 1, perPage: 30 }).catch(() => []),
    ]);
    return detailsOf(jobs, notes);
  };
  const readFile = async (id: string, path: string, ref: JsonValue | undefined, binary?: boolean) => {
    const content = await client.RepositoryFiles.showRaw(id, path, ref);
    if (binary && content instanceof Blob) return documentDataUrl(Buffer.from(await content.arrayBuffer()));
    const text = content instanceof Blob ? await content.text() : content;
    if (binary || !isString(text)) throw new Error('GitLab returned invalid file contents');
    if (Buffer.byteLength(text) > 5242880) throw Object.assign(new Error('This file is too large to show in full'), { status: 413, code: 'file-too-large' });
    return text;
  };
  return {
    ...labWrites(lab),
    ...reviews.methods,
    async listLabels(directory, selector, remote) {
      const { target } = await network(directory, selector, remote);
      const values = await client.ProjectLabels.all(target.project.id, { perPage: 100, maxPages: 1 });
      if (!Array.isArray(values)) throw new Error('GitLab returned an invalid label list');
      return values.flatMap(item => {
        const label = obj(item);
        if (!isString(label?.name) || !label.name) return [];
        return [isString(label.color) && label.color ? { name: label.name, color: label.color.replace(/^#/, '') } : { name: label.name }];
      });
    },
    async readUpload(directory, selector, remote, { secret, filename, range, signal, linked }) {
      if (!download) throw new Error('GitLab file downloads are unavailable');
      const { target } = await network(directory, selector, remote, { linked });
      return download(`projects/${target.project.id}/uploads/${secret}/${encodeURIComponent(filename)}`, { range, signal });
    },
    async listReviewerCandidates(directory, selector, remote, role) {
      const { target } = await network(directory, selector, remote);
      const query = { includeInherited: true, perPage: 100 };
      const members = await client.ProjectMembers.all(target.project.id, role === 'assignee' ? query : { ...query, maxPages: 1 });
      if (!Array.isArray(members)) throw new Error('GitLab returned an invalid member list');
      return members.flatMap(entry => {
        const raw = obj(entry);
        const user = raw?.state === 'active' ? mapGitLabUser(raw, identity) : null;
        if (!user) return [];
        const result = { id: user.id, login: user.username };
        return [user.avatarUrl ? { ...result, avatarUrl: user.avatarUrl } : result];
      });
    },
    async changeRequestStatus(directory, branch, remote) {
      const projects = await sources(directory, remote);
      const first = projects[0];
      const targets = await expand(projects, strict);
      const ids = new Set<JsonValue | undefined>(projects.map(item => item.raw.id));
      const history = async (target: Project, state: string) => requests(await list(target.project.id, state, branch), target.project);
      let selected: { target: Project; raw: JsonObject } | undefined;
      for (const target of targets) {
        const raw = obj((await history(target, 'opened')).find(item =>
          ids.has(obj(item)?.source_project_id) && obj(item)?.target_project_id === target.raw.id));
        if (raw) { selected = { target, raw }; break; }
      }
      if (!selected) {
        const id = obj(first.raw.forked_from_project)?.id ?? first.raw.id;
        const target = targets.find(item => item.raw.id === id) ?? first;
        const raw = obj((await history(target, 'all')).find(item => obj(item)?.state === 'merged' || obj(item)?.state === 'closed'));
        if (raw?.source_project_id === first.raw.id) selected = { target, raw };
      }
      const resolvedRemoteName = first.project.remoteName ?? null;
      const project = selected?.target.project ?? first.project;
      const defaultBranch = project.defaultBranch ?? null;
      if (!selected) return { identity, project, branch, changeRequest: null, resolvedRemoteName, defaultBranch };
      const changeRequest = request(selected.raw, project);
      return { identity, project, branch, changeRequest, ci: await ci(project.id, selected.raw),
        canMerge: obj(selected.raw.user)?.can_merge === true || changeRequest.mergeable === true, resolvedRemoteName, defaultBranch };
    },
    async listChangeRequests(directory, options = {}) {
      const filter = await filters(options, false);
      const [primary] = await sources(directory, options.remote);
      const { project } = (await expand([primary], strict)).at(-1) ?? primary;
      const page = options.page ?? 1;
      const result = pageOf(await list(project.id, filter.state, undefined, filter, page, options.query));
      return { items: requests(result.items, project).map(item => request(item, project)), page, hasMore: result.hasMore };
    },
    changeRequestContext: context,
    async listIssues(directory, options = {}) {
      const filter = await filters(options, true);
      const [{ project }] = await sources(directory, options.remote);
      const page = options.page ?? 1;
      const result = pageOf(await client.Issues.all({ projectId: project.id, ...filter, page, perPage: 20,
        maxPages: 1, search: options.query, showExpanded: true, withLabelsDetails: true }));
      const items = rows(result.items, 'issue').flatMap(item => {
        const raw = obj(item);
        if (raw?.issue_type === 'incident' || raw?.issue_type === 'test_case') return [];
        return (strict ? issue(item, project) : mapGitLabIssue(raw, identity, project)) ?? [];
      });
      return { items, page, hasMore: result.hasMore };
    },
    async getIssue(directory, number, selector, remote, { linked, includeReferences } = {}) {
      const { target } = await network(directory, selector, remote, { linked });
      const raw = await client.Issues.show(number, { projectId: target.project.id });
      const value = gitlabItemFlags(issue(raw, target.project, strict), target.raw);
      return includeReferences ? withIssueReferences(client, target.project, value, number, String(obj(raw)?.web_url ?? '')) : value;
    },
    async changeRequestPatch(directory, number, { project, remote, linked } = {}) {
      const { target } = await find(directory, number, project, { remote, linked, constrainToPrimary: true, requireNetwork: true });
      const { id, owner, name: repo } = target.project;
      const patch = required(await diffs(id, number), 'merge request diff list').map(item => {
        const raw = obj(item);
        if (!raw || ![raw.new_path, raw.old_path].some(path => isString(path) && path)) throw new Error('GitLab returned an invalid merge request diff');
        return gitPatchForDiff(raw);
      }).join('');
      return { patch, meta: { owner, repo, number } };
    },
    async changeRequestFileContents(directory, number, { project, remote, path, previousPath, status, binary, linked }) {
      const { target, raw } = await find(directory, number, project, { remote, linked, constrainToPrimary: true, requireNetwork: true });
      const refs = obj(obj(raw)?.diff_refs);
      if (![refs?.base_sha, refs?.head_sha].every(value => /^[0-9a-f]{40}$/.test(String(value)))) throw new Error('GitLab returned invalid merge request refs');
      const [original, modified] = await Promise.all([status === 'A' ? '' : readFile(target.project.id, previousPath || path, refs?.base_sha, binary),
        status === 'D' ? '' : readFile(target.project.id, path, refs?.head_sha, binary)]);
      return { original, modified };
    },
    async liveSummaries({ refs = [], issueRefs = [], details: include }) {
      const [summaries, issueSummaries] = await Promise.all([
        mapLimited(refs, 4, ref => optional(async () => {
          if (!ref) return null;
          const path = `${ref.owner}/${ref.repo}`;
          const reply = await client.MergeRequests.show(path, ref.number);
          const raw = obj(reply);
          const source = raw?.source_project_id;
          const fork = raw?.state === 'merged' && integer(source) && source !== raw.target_project_id
            ? await optional(async () => obj(await client.Projects.show(source))?.path_with_namespace) : undefined;
          const extra = include ? await details(path, raw) : null;
          const summary = liveMergeRequestSummary(ref, reply, isString(fork) && fork ? fork : undefined);
          if (summary && extra) Object.assign(summary, extra);
          return summary;
        })),
        mapLimited(issueRefs, 4, ref => optional(async () => ref ? liveIssueSummary(ref,
          await client.Issues.show(ref.number, { projectId: `${ref.owner}/${ref.repo}` })) : null)),
      ]);
      return { summaries: summaries.filter(isPresent), issueSummaries: issueSummaries.filter(isPresent) };
    },
    async issueComments(directory, number, selector, remote, { linked } = {}) {
      const { target: { project } } = await network(directory, selector, remote, { linked });
      const { url } = issue(await client.Issues.show(number, { projectId: project.id }), project, strict);
      const notes = await collection(page => client.IssueNotes.all(project.id, number, page), 'issue has more comments');
      return rows(notes, 'issue note').flatMap(item => {
        if (obj(item)?.system === true) return [];
        const note = mapGitLabNote(obj(item), identity, url);
        if (strict) {
          required(note, 'issue note');
          validate('issue note', item);
        }
        return note ? [{ ...note, ...capabilities(item) }] : [];
      });
    },
    async projectUpstream(directory, remote) {
      const [source] = await sources(directory, remote);
      const parent = obj(source.raw.forked_from_project)?.id;
      return integer(parent) ? { identity, isFork: true, upstream: (await showProject(parent)).project }
        : { identity, isFork: false, upstream: null };
    },
    async projectBranches(directory, selector, remote) {
      const { target } = await network(directory, selector, remote, { requireComplete: true });
      const values = await collection(page => client.Branches.all(target.project.id, page), 'project has more branches');
      return rows(values, 'branch').flatMap(item => {
        const name = obj(item)?.name;
        if (isString(name) && name.trim()) return [name];
        if (strict) throw new Error('GitLab returned an invalid branch');
        return [];
      });
    },
  };
};
