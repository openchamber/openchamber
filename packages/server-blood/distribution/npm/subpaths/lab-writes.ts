import { binding } from './native.js';
import { outcome } from './forge-write.js';
import { obj, validate, type Args, type Lab, type Reply, type Service } from './lab-service.js';
import { stale } from './lab-reviews.js';
import { gitlabItemWrites } from './lib/gitlab/item-writes.js';
import { isString } from './lib/gitlab/validation.js';
import { upstreamStatusOf } from './lib/source-control/mutation-classification.js';

type Writes = Pick<Service, Extract<keyof Service, `resolve${'Create' | 'ChangeRequest' | 'Issue'}Mutation` |
  `set${string}` | `comment${string}` | `rebase${string}` | `delete${'ChangeRequest' | 'Issue'}Comment` |
  `update${'ChangeRequest' | 'Issue'}${'' | 'Comment'}` | `${'ready' | 'draft' | 'create' | 'merge'}ChangeRequest` |
  Exclude<Extract<keyof Service, `reconcile${string}`>, 'reconcileThreadResolve' | 'reconcileReviewDismiss'>>>;
type Existing = Args<'draftChangeRequest'>[0];
const titleOf = binding<(title: string, draft: boolean) => string>('forges.labTitle');
const mismatch = (message: string) => Object.assign(new Error(`GitLab mutation ${message}`),
  { code: 'SOURCE_CONTROL_MUTATION_REMOTE_MISMATCH', status: 409 });
const failed = () => ({ state: 'failed', result: { failureStatus: 409, failureCode: 'SOURCE_CONTROL_MUTATION_NOT_APPLIED' } });
const stateEvent = (state: string) => ({ stateEvent: state === 'closed' ? 'close' : 'reopen' });
function comments(notes: Lab['client']['IssueNotes'], kind: string) {
  const before = async ({ providerTarget: { projectId, number }, commentId }: Args<'deleteIssueComment'>[0]) =>
    validate('note', await notes.show(projectId, number, Number(commentId)), number, kind);
  return {
    async comment({ providerTarget: { projectId, number }, body }: Args<'commentIssue'>[0]) {
      validate('note', await notes.create(projectId, number, body));
    },
    async update(input: Args<'updateIssueComment'>[0]) {
      await before(input);
      const { providerTarget: { projectId, number }, commentId, body } = input;
      const raw = obj(await notes.edit(projectId, number, Number(commentId), { body }));
      if (!raw || String(raw.id) !== String(commentId) || raw.body !== body) throw new Error('GitLab returned an unexpected note');
      return {};
    },
    async remove(input: Args<'deleteIssueComment'>[0]) {
      await before(input);
      await notes.remove(input.providerTarget.projectId, input.providerTarget.number, Number(input.commentId));
      return {};
    },
    async reconcile(...[{ projectId, number }, action, { commentId, body }]: Args<'reconcileIssueComment'>) {
      try {
        const note = obj(await notes.show(projectId, number, Number(commentId)));
        return outcome(action !== 'delete' && Boolean(note) && note?.body === body);
      } catch (error) { return outcome(action === 'delete' && upstreamStatusOf(error) === 404); }
    },
  };
}
export function labWrites(lab: Lab): Writes {
  const { client, showProject, network, sources, targetOf, find, mutation, confirm, issue, list, requests } = lab;
  const { MergeRequests: mr, Issues: issues } = client;
  const pulls = comments(client.MergeRequestNotes, 'MergeRequest');
  const tickets = comments(client.IssueNotes, 'Issue');
  const checked = (raw: Reply, input: Existing | Args<'createChangeRequest'>[0]) =>
    confirm(raw, input.targetProject, input.providerTarget, input.expectedTarget);
  const draft = async (input: Existing, value: boolean) => {
    const { projectId, number } = input.providerTarget;
    const current = checked(await mr.show(projectId, number), input);
    if (current.draft === value) return true;
    return checked(await mr.edit(projectId, number, { title: titleOf(current.title, value) }), input).draft === value;
  };
  return {
    ...gitlabItemWrites({ client, showProject, requireIssue: issue, requireMutationResponse: confirm, requireMutationMergeRequest: mutation }),
    async resolveCreateMutation(context, expected, options = {}) {
      const { directory, primaryRemote } = context;
      if (options.remote !== undefined && options.remote !== primaryRemote) throw mismatch('remote does not match the bound primary remote');
      const { primary, target, targets } = await network(directory, expected.project, primaryRemote, { requireComplete: true });
      const head = options.headRemote ?? primaryRemote;
      const source = head === primaryRemote ? primary : (await sources(directory, head))[0];
      if (!targets.some(item => item.project.id === source.project.id)) throw mismatch('head remote is outside the bound repository network');
      return { providerTarget: { sourceProjectId: source.project.id, targetProjectId: target.project.id },
        target: targetOf(context, target.project, { head: expected.head, base: expected.base }) };
    },
    async resolveChangeRequestMutation(context, expected) {
      const { target, raw } = await find(context.directory, expected.number, expected.project,
        { remote: context.primaryRemote, constrainToPrimary: true, requireNetwork: true });
      const request = mutation(raw, target.project);
      return { providerTarget: { projectId: target.project.id, number: request.number }, request,
        target: targetOf(context, target.project, request, expected) };
    },
    async resolveIssueMutation(context, expected) {
      if ([expected.head, expected.base, expected.headSha].some(value => value !== undefined)) {
        throw Object.assign(new Error('GitLab issue target is invalid'), { code: 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT', status: 400 });
      }
      const { target: { project } } = await network(context.directory, expected.project, context.primaryRemote);
      const { number } = issue(await issues.show(expected.number, { projectId: project.id }), project);
      if (number !== expected.number) throw new Error('GitLab returned an invalid issue');
      return { providerTarget: { projectId: project.id, number }, target: targetOf(context, project, { number }) };
    },
    async setChangeRequestState(input) {
      const { projectId, number } = input.providerTarget;
      const { state } = checked(await mr.edit(projectId, number, stateEvent(input.state)), input);
      if (state !== input.state) throw new Error('GitLab returned an unexpected merge request state');
      return { state };
    },
    async setIssueState({ providerTarget: { projectId, number }, targetProject, state }) {
      const current = issue(await issues.edit(projectId, number, stateEvent(state)), targetProject);
      if (current.number !== number || current.state !== state) throw new Error('GitLab returned an unexpected issue state');
      return { state: current.state };
    },
    async updateIssue({ providerTarget: { projectId, number }, targetProject, title, body }) {
      const raw = await issues.edit(projectId, number, body === undefined ? { title } : { title, description: body });
      const current = issue(raw, targetProject);
      if (current.number !== number || current.title !== title || (body !== undefined && (current.body ?? '') !== body)) {
        throw new Error('GitLab returned an unexpected issue');
      }
      return {};
    },
    async setLabels({ providerTarget: { projectId, number }, labels, kind }) {
      const api = kind === 'issue-labels' ? issues : mr;
      if (obj(await api.edit(projectId, number, { labels: labels.join(',') }))?.iid !== number) throw new Error('GitLab returned an invalid edit result');
      return {};
    },
    async setReviewers(input) {
      const { projectId, number } = input.providerTarget;
      checked(await mr.edit(projectId, number, { reviewerIds: input.reviewers.map(Number) }), input);
      return {};
    },
    async reconcileSetMutation({ projectId, number }, kind, names) {
      const raw = obj(kind === 'issue-labels' ? await issues.show(number, { projectId }) : await mr.show(projectId, number));
      const reviewers = kind === 'change-request-reviewers';
      const entries = reviewers ? raw?.reviewers : raw?.labels;
      return outcome(Array.isArray(entries) && entries.length === names.length && entries.every(item => {
        const value = reviewers ? String(obj(item)?.id) : isString(item) ? item : obj(item)?.name;
        return isString(value) && names.includes(value);
      }));
    },
    async reconcileIssueUpdate({ projectId, number }, { title, body }) {
      const { project } = await showProject(projectId);
      const current = issue(await issues.show(number, { projectId }), project);
      return outcome(current.title === title && (body === undefined || (current.body ?? '') === body));
    },
    async reconcileStateMutation({ projectId, number }, kind, state) {
      const { project } = await showProject(projectId);
      const current = kind === 'issue-state' ? issue(await issues.show(number, { projectId }), project)
        : mutation(await mr.show(projectId, number), project);
      if (current.state === state) return { state: 'succeeded', result: { state } };
      return current.state === 'open' || current.state === 'closed' ? failed() : { state: 'outcome-unknown' };
    },
    commentChangeRequest: pulls.comment, commentIssue: tickets.comment,
    updateChangeRequestComment: pulls.update, deleteChangeRequestComment: pulls.remove, reconcileChangeRequestComment: pulls.reconcile,
    updateIssueComment: tickets.update, deleteIssueComment: tickets.remove, reconcileIssueComment: tickets.reconcile,
    async reconcileCreateMutation({ sourceProjectId, targetProjectId }, target) {
      const items = requests(await list(targetProjectId, 'all', target.head), target.project);
      const matches = items.filter(item => {
        const raw = obj(item);
        return raw?.source_project_id === Number(sourceProjectId) && raw.target_project_id === Number(targetProjectId) && raw.target_branch === target.base;
      }).map(raw => mutation(raw, target.project));
      return outcome(matches.length === 1);
    },
    async reconcileChangeRequestMutation({ projectId, number }, kind) {
      const raw = await mr.show(projectId, number);
      const current = mutation(raw, (await showProject(projectId)).project);
      if (kind === 'change-request-merge') {
        if (current.state === 'merged') return { state: 'succeeded', result: { merged: true } };
        if (current.state === 'open' || current.state === 'closed') return failed();
      }
      if (kind === 'change-request-ready') return current.draft ? failed() : { state: 'succeeded', result: { ready: true } };
      if (kind === 'change-request-draft') return current.draft ? { state: 'succeeded', result: { draft: true } } : failed();
      return { state: 'outcome-unknown' };
    },
    async createChangeRequest(input) {
      const { providerTarget: { sourceProjectId, targetProjectId }, head, base, title, body } = input;
      checked(await mr.create(sourceProjectId, head, base, input.draft ? titleOf(title, true) : title, { description: body, targetProjectId }), input);
      return {};
    },
    async updateChangeRequest(input) {
      const { projectId, number } = input.providerTarget;
      checked(await mr.edit(projectId, number, { title: input.title, description: input.body }), input);
      return {};
    },
    async mergeChangeRequest(input) {
      if (input.method === 'rebase') throw Object.assign(new Error('GitLab does not support rebase as an atomic merge method'), { status: 400 });
      const { projectId, number } = input.providerTarget;
      const sha = input.expectedTarget?.headSha;
      const squash = input.method === 'squash';
      let raw: Reply;
      try { raw = await mr.merge(projectId, number, sha ? { squash, sha } : { squash }); }
      catch (error) {
        if (sha && upstreamStatusOf(error) === 409) throw stale();
        throw error;
      }
      return { merged: checked(raw, input).state === 'merged', message: obj(raw)?.merge_error || undefined };
    },
    readyChangeRequest: async input => ({ ready: await draft(input, false) }),
    draftChangeRequest: async input => ({ draft: await draft(input, true) }),
  };
}
