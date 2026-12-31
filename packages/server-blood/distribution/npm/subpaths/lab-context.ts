import { binding } from './native.js';
import { collection, integer, obj, pageOf, validate, type Lab, type Reply, type Service } from './lab-service.js';
import { labReviews, notesOf } from './lab-reviews.js';
import { isPresent, isString } from './lib/gitlab/validation.js';
import { mapGitLabCI, mapGitLabCommit, mapGitLabDiff, mapGitLabNote, mapGitLabUser, mapGitLabVerdictNote } from './lib/gitlab/mappers.js';
import { readDiffStats, readReviewerStates } from './lib/gitlab/context-extras.js';
import { readReviewSummaries } from './lib/gitlab/review-summaries.js';
import { systemReferences, withReferences } from './lib/gitlab/references.js';
import { gitlabBranchFlags } from './lib/gitlab/item-writes.js';
import type { JsonObject, JsonValue } from './lib/shared/json-values.js';

type Layer = { number: number; title: string; url: string; state: string; draft: boolean; head: string };
const layer = binding<(raw: Reply | undefined, id: number) => Layer | null>('forges.labChain');
interface LabContext {
  ci(id: string, value: Reply, details?: boolean): Promise<ReturnType<typeof mapGitLabCI>>;
  context: Service['changeRequestContext'];
}
export function labContext(lab: Lab, permissions: ReturnType<typeof labReviews>['permissions']): LabContext {
  const { client, identity, find, strict, discussions, diffs, showProject, rows, request, capabilities } = lab;
  const ci = async (id: string, value: Reply, details = false): Promise<ReturnType<typeof mapGitLabCI>> => {
    const raw = obj(value);
    const pipeline = obj(raw?.head_pipeline ?? raw?.pipeline);
    if (!integer(pipeline?.id) || !isString(pipeline.status) || !pipeline.status.trim()) return null;
    try {
      const jobs = details ? validate('jobs', await client.Jobs.all(integer(pipeline.project_id) ? pipeline.project_id : id,
        { pipelineId: pipeline.id, maxPages: 1, perPage: 100 })) : [];
      return jobs ? mapGitLabCI(pipeline, jobs, identity) : null;
    } catch { return null; }
  };
  const stack = async (raw: JsonObject | undefined, defaultBranch: JsonValue | undefined) => {
    const projectId = raw?.target_project_id;
    if (raw?.state !== 'opened' || !integer(projectId)) return null;
    const current = layer(raw, projectId);
    if (!current) return null;
    const seen = new Set([current.number]);
    const layers = [current];
    let base = String(raw.target_branch);
    let head = current.head;
    for (const below of [true, false]) {
      for (let i = 0; i < 10 && (below ? base : head) !== defaultBranch; i++) {
        const filter = below ? { sourceBranch: base } : { targetBranch: head };
        const { items } = pageOf(await client.MergeRequests.all({ projectId, state: 'opened', maxPages: 1, perPage: 2, showExpanded: true, ...filter }));
        const next = items?.length === 1 ? layer(items[0], projectId) : null;
        if (!next || seen.has(next.number)) break;
        seen.add(next.number);
        if (below) {
          layers.unshift(next);
          base = String(obj(items?.[0])?.target_branch);
        } else {
          layers.push(next);
          head = next.head;
        }
      }
    }
    return layers.length > 1 ? { number: null, base, layers } : null;
  };
  const context: Service['changeRequestContext'] = async (directory, number, options = {}) => {
    const { remote, linked, constrainToPrimary, includeTimeline, includeDiff } = options;
    const { target, raw: reply } = await find(directory, number, options.project, { remote, linked, constrainToPrimary });
    const { project } = target;
    const { id } = project;
    const raw = obj(reply);
    const source = raw?.source_project_id;
    const [entries, changes, pipeline, reviews, headProject, commits, stats, access, reviewerStates, chain] = await Promise.all([
      includeTimeline ? discussions(id, number) : collection(page => client.MergeRequestNotes.all(id, number, page), 'merge request has more notes'),
      includeDiff ? diffs(id, number) : [],
      ci(id, reply, options.includeCIDetails),
      includeTimeline ? readReviewSummaries(client, project, number) : undefined,
      integer(source) && source !== target.raw.id ? showProject(source).then(item => item.project) : null,
      includeTimeline ? client.MergeRequests.allCommits(id, number, { maxPages: 1, perPage: 50, showExpanded: true }).then(pageOf) : null,
      includeDiff ? readDiffStats(client, project, number) : null,
      includeTimeline ? permissions(project, number) : null,
      includeTimeline ? readReviewerStates(client, id, number, raw, identity) : undefined,
      stack(raw, target.raw.default_branch).catch(() => undefined),
    ]);
    const sha = obj(raw?.diff_refs)?.head_sha;
    const head = isString(sha) ? sha : isString(raw?.sha) ? raw.sha : undefined;
    const sourceNotes = includeTimeline ? notesOf(entries, access, head) : entries;
    const notes = rows(sourceNotes, 'merge request note');
    const changeset = rows(changes, 'merge request diff');
    const mapped = notes.flatMap(item => {
      if (!raw) throw new TypeError('Missing response object');
      const note = mapGitLabNote(obj(item), identity, raw.web_url);
      if (note) {
        if (strict) validate('merge request note', item);
        return [{ ...note, ...capabilities(item) }];
      }
      if (strict && obj(item)?.system !== true) throw new Error('GitLab returned an invalid merge request note');
      return [];
    });
    const files = changeset.flatMap(item => {
      const file = mapGitLabDiff(obj(item));
      if (!file) {
        if (strict) throw new Error('GitLab returned an invalid merge request diff');
        return [];
      }
      if (isString(file.path)) Object.assign(file, stats?.get(file.path));
      return [file];
    });
    const changeRequest = request(reply, project);
    if (headProject) changeRequest.headProject = headProject;
    const reviewers = Array.isArray(raw?.reviewers) ? raw.reviewers : [];
    const fields = { identity, project, changeRequest,
      issueComments: mapped.filter(note => !note.path), reviewComments: mapped.filter(note => note.path), files,
      diff: files.map(file => file.patch).filter(Boolean).join('\n'), ci: pipeline,
      canDismissReviews: changeRequest.state === 'open',
      reviewers: reviewers.map(user => mapGitLabUser(obj(user), identity)).filter(isPresent),
      verdicts: notes.flatMap(item => mapGitLabVerdictNote(obj(item), identity, raw?.web_url) ?? []),
    };
    const value = gitlabBranchFlags(reviews === undefined ? fields : { ...fields, reviews }, target.raw);
    const states = reviewerStates === undefined ? value : { ...value, reviewerStates };
    const data = chain === undefined ? states : { ...states, stack: chain };
    if (!includeTimeline) return data;
    const refs = options.includeReferences ? withReferences(data, systemReferences(sourceNotes, String(raw?.web_url ?? ''),
      `${project.owner}/${project.name}`)) : data;
    return { ...refs, commits: rows(commits?.items, 'merge request commit').map(item => mapGitLabCommit(obj(item))).filter(isPresent).reverse(),
      commitsComplete: !commits?.hasMore };
  };
  return { ci, context };
}
