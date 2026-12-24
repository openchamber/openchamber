import { fieldAt, requireField } from './contracts.js';
import type { GitHubEnvelope, Octokit } from './contracts.js';
import { invalidProviderPayload, isPlainObject, isProviderString } from './mappers.js';
import { readMergeEligibility } from './merge-bypass.js';
import { enableMergeWhenReady } from './merge-when-ready.js';
import { failureFields, graphqlRejection, mutationError, providerRejection, statusOf } from './mutation-errors.js';
import type { MutationResult } from '../source-control/mutation-storage.js';

const MERGE_ASYNC_POLL_MS = 1000;
const MERGE_ASYNC_WAIT_MS = 20_000;
const isMergeAsyncStatus = (value: unknown): value is 'pending' | 'merged' | 'enqueued' | 'failed' =>
  value === 'pending' || value === 'merged' || value === 'enqueued' || value === 'failed';
const isMergeAsyncAnswer = (data: unknown): data is { status: 'pending' | 'merged' | 'enqueued' | 'failed'; details?: unknown } =>
  isPlainObject(data) && isMergeAsyncStatus(fieldAt(data, 'status'));
const mergeAsyncAnswer = (data: GitHubEnvelope['data']) => {
  if (!isMergeAsyncAnswer(data)) throw invalidProviderPayload('GitHub returned an invalid merge result');
  const details = isPlainObject(data.details) ? data.details : {};
  const uuid = fieldAt(details, 'uuid');
  const message = fieldAt(details, 'message');
  return {
    status: data.status,
    uuid: isProviderString(uuid) ? uuid : null,
    message: isProviderString(message) ? message : null,
  };
};
type Project = Parameters<typeof enableMergeWhenReady>[1];
type MergeTarget = Parameters<typeof enableMergeWhenReady>[2];
export type MergeMethod = 'merge' | 'squash' | 'rebase';
interface MergeRequest { octokit: Octokit; project: Project; target: MergeTarget; method: MergeMethod; bypassRules: boolean }

const mergeClassic = async (octokit: Octokit, project: Project, target: MergeTarget, method: MergeMethod) => {
  const merged = await octokit.rest.pulls.merge({
    owner: project.owner, repo: project.name, pull_number: target.number, merge_method: method, sha: target.headSha,
  });
  const data = merged?.data;
  if (!isPlainObject(data) || Object.prototype.toString.call(data.merged) !== '[object Boolean]'
    || (data.message !== undefined && !isProviderString(data.message))) {
    throw invalidProviderPayload('GitHub returned an invalid merge result');
  }
  return { merged: data.merged };
};

const classicWouldBypass = async (octokit: Octokit, project: Project, target: MergeTarget) => {
  try {
    const pull = await readMergeEligibility({ octokit, owner: project.owner, repo: project.name, number: requireField(target.number, 'number') });
    return pull !== null && pull.viewerCanMergeAsAdmin && pull.heldByRules;
  } catch {
    return false;
  }
};

export const mergePullRequest = async ({ octokit, project, target, method, bypassRules }: MergeRequest): Promise<MutationResult> => {
  const whenReady = async () => {
    if (bypassRules) return null;
    try { return await enableMergeWhenReady(octokit, project, target, method); }
    catch (error) { throw graphqlRejection(error); }
  };
  const route = { owner: project.owner, repo: project.name, pull_number: target.number };
  const request = { ...route, merge_method: method, sha: target.headSha };
  let answer;
  try {
    const response = await octokit.request('PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge-async', bypassRules
      ? { ...request, merge_action: 'direct_merge', bypass_rules: true }
      : request);
    answer = mergeAsyncAnswer(response?.data);
  } catch (error) {
    const status = statusOf(error);
    if (status === 404) {
      if (!bypassRules && await classicWouldBypass(octokit, project, target)) {
        const waiting = await whenReady();
        if (waiting) return waiting;
        throw mutationError('Branch rules block this merge', 'SOURCE_CONTROL_MUTATION_REJECTED', 405);
      }
      try { return await mergeClassic(octokit, project, target, method); }
      catch (classicError) {
        const classicStatus = statusOf(classicError);
        if (classicStatus === 403 || classicStatus === 405 || classicStatus === 422) {
          const waiting = await whenReady();
          if (waiting) return waiting;
        }
        throw providerRejection(classicError);
      }
    }
    const data = failureFields(failureFields(error)?.response)?.data;
    const answered = (status === 400 || status === 409) && isMergeAsyncAnswer(data);
    if (!answered && (status === 400 || status === 403 || status === 405 || status === 422)) {
      const waiting = await whenReady();
      if (waiting) return waiting;
    }
    if (!answered) throw providerRejection(error);
    answer = mergeAsyncAnswer(data);
  }
  const deadline = Date.now() + MERGE_ASYNC_WAIT_MS;
  while (answer.status === 'pending' && answer.uuid && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, MERGE_ASYNC_POLL_MS));
    try {
      const response = await octokit.request('GET /repos/{owner}/{repo}/pulls/{pull_number}/merge-async/{uuid}', { ...route, uuid: answer.uuid });
      answer = mergeAsyncAnswer(response?.data);
    } catch {
      return { merged: false, outcome: 'merging' };
    }
  }
  if (answer.status === 'failed') {
    const waiting = await whenReady();
    if (waiting) return waiting;
    throw mutationError(answer.message ?? 'GitHub could not merge the pull request', 'SOURCE_CONTROL_MUTATION_REJECTED', 422);
  }
  if (answer.status === 'merged') return { merged: true };
  if (bypassRules && answer.status === 'enqueued') {
    throw mutationError('The pull request is in the merge queue. Take it out of the queue first, then merge past the rules.', 'SOURCE_CONTROL_MUTATION_REJECTED', 409);
  }
  return { merged: false, outcome: answer.status === 'enqueued' ? 'queued' : 'merging' };
};
