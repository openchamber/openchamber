import { createHash } from 'node:crypto';
import { binding } from './native.js';
import { outcome } from './forge-write.js';
import { obj, validate, type Args, type Lab, type Reply, type Result, type Service } from './lab-service.js';
import { isString } from './lib/gitlab/validation.js';
import { gitlabReviewMethods, toReviewPerson } from './lib/gitlab/review-summaries.js';
import { pairedDiffLine } from './lib/source-control/review-position.js';
import { upstreamStatusOf } from './lib/source-control/mutation-classification.js';
import type { JsonObject, JsonValue } from './lib/shared/json-values.js';
import type { SourceControlProjectRef } from '@openchamber/sdk';

type Permissions = { reply: boolean; resolve: Map<JsonValue | undefined, boolean> } | null;
type Reviews = Pick<Service, 'replyToThread' | 'resolveThread' | 'startThread' | 'reviewState' | 'addReviewComment' |
  'updateReviewComment' | 'deleteReviewComment' | 'discardReview' | 'reconcileThreadResolve' | 'reviewChangeRequest' |
  'dismissReview' | 'reconcileReviewDismiss'>;
const parse = binding<(payload: Reply | undefined) => Permissions>('forges.labPermissions');
export const notesOf = binding<(rows: JsonValue[] | null, permissions: Permissions, sha?: string) => JsonValue[] | null>('forges.labNotes');
const resolved = binding<(value: Reply) => boolean | null>('forges.labThreadState');
type ThreadInput = { raw: Reply; headSha: JsonValue | undefined; url: string; number: number; drafts: JsonObject[];
  discussions: JsonValue[]; viewer: Reply; permissions: Permissions };
const reviewState = binding<(args: ThreadInput, person: typeof toReviewPerson) => Result<'reviewState'>>('forges.labReviewState');
const digest = (path: string) => createHash('sha1').update(path).digest('hex');
const positionOf = binding<(position: Args<'addReviewComment'>[0]['position'], diff: JsonObject, refs: JsonObject,
  pair: typeof pairedDiffLine, hash: typeof digest) => JsonObject>('forges.labPosition');
const permissionsQuery = `query($path: ID!, $iid: String!) {
  project(fullPath: $path) {
    mergeRequest(iid: $iid) {
      discussionLocked
      userPermissions { createNote }
      discussions(first: 100) { nodes { id notes(first: 1) { nodes { userPermissions { resolveNote } } } } }
    }
  }
}`;
const changesQuery = `mutation($path: ID!, $iid: String!) {
  mergeRequestRequestChanges(input: { projectPath: $path, iid: $iid }) {
    mergeRequest { iid }
    errors
  }
}`;
export const stale = () => Object.assign(new Error('GitLab merge request headSha changed'),
  { code: 'SOURCE_CONTROL_MUTATION_TARGET_MISMATCH', status: 409 });
export function labReviews({ client, find, mutation, diffs, discussions }: Lab) {
  const { MergeRequestDraftNotes: drafts, MergeRequestDiscussions: threads, MergeRequests: requests } = client;
  const graphql = async (query: string, project: SourceControlProjectRef, number: number) => {
    const variables = { path: `${project.owner}/${project.name}`, iid: String(number) };
    return (await requests.requester.post('../graphql', { body: { query, variables } }))?.body;
  };
  const permissions = async (project: SourceControlProjectRef, number: number) => {
    try { return parse(await graphql(permissionsQuery, project, number)); }
    catch { return null; }
  };
  const changes = async (project: SourceControlProjectRef, number: number) => {
    const payload = obj(await graphql(changesQuery, project, number));
    const result = obj(obj(payload?.data)?.mergeRequestRequestChanges);
    const errors = [...(Array.isArray(payload?.errors) ? payload.errors.map(error => obj(error)?.message) : []),
      ...(Array.isArray(result?.errors) ? result.errors : [])].filter(message => isString(message) && message.trim());
    if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 422 });
    if (!obj(result?.mergeRequest)) throw new Error('GitLab returned an invalid request-changes result');
  };
  const mine = async (id: string, n: number) => validate('drafts', await drafts.all(id, n));
  const methods: Reviews = {
    async replyToThread({ providerTarget: { projectId, number }, threadId, body }) {
      validate('note', await threads.addNote(projectId, number, threadId, body));
      return {};
    },
    async resolveThread({ providerTarget: { projectId, number }, threadId, resolved: value }) {
      const raw = await threads.resolve(projectId, number, threadId, value);
      if (obj(raw)?.id !== threadId || resolved(raw) !== value) throw new Error('GitLab returned an invalid thread');
      return {};
    },
    async startThread({ providerTarget: { projectId, number }, body }) {
      const id = obj(await threads.create(projectId, number, body))?.id;
      if (!isString(id) || !id) throw new Error('GitLab returned an invalid thread');
      return {};
    },
    ...gitlabReviewMethods(client),
    async reviewState(directory, number, selector, remote) {
      const { target, raw } = await find(directory, number, selector, { remote, constrainToPrimary: true });
      const request = mutation(raw, target.project);
      const headSha = obj(obj(raw)?.diff_refs)?.head_sha ?? request.headSha;
      const [pending, rows, viewer, access] = await Promise.all([mine(target.project.id, number), discussions(target.project.id, number),
        client.Users.showCurrentUser(), permissions(target.project, number)]);
      if (!rows) throw new TypeError('Missing GitLab discussion list');
      return reviewState({ raw, headSha, url: request.url, number, drafts: pending, discussions: rows, viewer, permissions: access }, toReviewPerson);
    },
    async addReviewComment({ providerTarget: { projectId, number }, position, body }) {
      const refs = obj(obj(await requests.show(projectId, number))?.diff_refs);
      if (!isString(refs?.base_sha) || !isString(refs.start_sha) || !isString(refs.head_sha)) throw new Error('GitLab returned an invalid merge request');
      const files = await diffs(projectId, number);
      if (!files) throw new TypeError('Missing GitLab diff list');
      const file = obj(files.find(entry => obj(entry)?.new_path === position.path || obj(entry)?.old_path === position.path));
      if (!file) throw Object.assign(new Error('This file is not in the merge request'), { status: 422 });
      validate('draft note', await drafts.create(projectId, number, body, { position: positionOf(position, file, refs, pairedDiffLine, digest) }));
      return {};
    },
    async updateReviewComment({ providerTarget: { projectId, number }, commentId, body }) {
      const path = `projects/${encodeURIComponent(projectId)}/merge_requests/${number}/draft_notes/${Number(commentId)}`;
      validate('draft note', (await requests.requester.put(path, { body: { note: body } })).body);
      return {};
    },
    async deleteReviewComment({ providerTarget: { projectId, number }, commentId }) {
      await drafts.remove(projectId, number, Number(commentId));
      return {};
    },
    async discardReview({ providerTarget: { projectId, number } }) {
      for (const note of await mine(projectId, number)) await drafts.remove(projectId, number, note.id);
      return {};
    },
    async reconcileThreadResolve({ projectId, number }, threadId, value) {
      return outcome(resolved(await threads.show(projectId, number, threadId)) === value);
    },
    async reviewChangeRequest({ providerTarget: { projectId, number }, targetProject, expectedTarget, verdict, body }) {
      const pending = await mine(projectId, number);
      if (verdict === 'comment' && !pending.length && body === undefined) {
        throw Object.assign(new Error('A review with no comments needs text'), { status: 422 });
      }
      if (pending.length) await drafts.publishBulk(projectId, number);
      if (verdict === 'approve') {
        try { await client.MergeRequestApprovals.approve(projectId, number, { sha: expectedTarget.headSha }); }
        catch (error) {
          const status = upstreamStatusOf(error);
          if (status === 409) throw stale();
          if (status === 401) throw Object.assign(new Error('GitLab did not allow this approval'), { status: 403 });
          throw error;
        }
      } else if (verdict === 'request-changes') await changes(targetProject, number);
      if (body === undefined) return { commented: false };
      try {
        validate('note', await client.MergeRequestNotes.create(projectId, number, body));
        return { commented: true };
      } catch { return { commented: false }; }
    },
  };
  return { permissions, methods };
}
