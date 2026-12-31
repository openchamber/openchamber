import { binding } from '../../native.js';
import { splitPatchByFile } from '../git/patch-paths.js';
import { isPlainObject } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
export type * from '../../../contracts/lib/gitea/mappers.js';
type Api = typeof import('../../../contracts/lib/gitea/mappers.js');
const title = binding<{ (input: string): boolean; (input: string, mode: string): string }>('forges.teaTitle');
export const isDraftTitle = (input: string) => title(input);
export const asDraftTitle = (input: string) => title(input, 'draft');
export const asReadyTitle = (input: string) => title(input, 'ready');
export const mapGiteaUser = binding<Api['mapGiteaUser']>('forges.teaUser');
export const branchRepoId = binding<Api['branchRepoId']>('forges.teaBranch');
export const mapGiteaCommit = binding<Api['mapGiteaCommit']>('forges.teaCommit');
export const mapGiteaChangedFile = binding<Api['mapGiteaChangedFile']>('forges.teaFile');
export const mapGiteaCI = binding<Api['mapGiteaCI']>('forges.teaCI');
export const SUBMITTED_REVIEW_STATES: Api['SUBMITTED_REVIEW_STATES'] = new Set<JsonValue | undefined>(['APPROVED', 'REQUEST_CHANGES', 'COMMENT']);
export const splitUnifiedDiff: Api['splitUnifiedDiff'] = diff => typeof diff === 'string' ? splitPatchByFile(diff) : new Map();
function decode(path: string) {
  try { return decodeURIComponent(path); } catch { return null; }
}
type Repo = Api['mapGiteaRepo'];
const repo = binding<(...args: [...Parameters<Repo>, typeof decode]) => ReturnType<Repo>>('forges.teaRepo');
export const mapGiteaRepo: Repo = (raw, identity, remote) => repo(raw, identity, remote, decode);
const item = binding<{
  (...args: [...Parameters<Api['mapGiteaIssue']>, false]): ReturnType<Api['mapGiteaIssue']>;
  (...args: [...Parameters<Api['mapGiteaPull']>, true]): ReturnType<Api['mapGiteaPull']>;
}>('forges.teaItem');
export const mapGiteaPull: Api['mapGiteaPull'] = (raw, identity, project) => item(raw, identity, project, true);
export const mapGiteaIssue: Api['mapGiteaIssue'] = (raw, identity, project) => item(raw, identity, project, false);
type Comment = Api['mapGiteaComment'];
const comment = binding<(...args: [...Parameters<Comment>, string?]) => ReturnType<Comment>>('forges.teaComment');
export const mapGiteaComment: Comment = (raw, identity, url = '', viewer = null) => comment(raw, identity, url, viewer);
export const mapGiteaReviewComment: Api['mapGiteaReviewComment'] = (raw, identity, url = '') => comment(raw, identity, url, null, 'inline');
export const mapGiteaReviewBody: Api['mapGiteaReviewBody'] = (raw, identity, url = '') => comment(raw, identity, url, null, 'review');
const verdict = binding<Api['mapGiteaVerdict']>('forges.teaVerdict');
export const mapGiteaVerdict: Api['mapGiteaVerdict'] = (raw, identity, url = '') => verdict(raw, identity, url);
const date = (value: JsonValue) => isPlainObject(value) && typeof value.submitted_at === 'string' ? value.submitted_at : '';
const order = (a: JsonValue, b: JsonValue) => date(a).localeCompare(date(b));
type States = Api['mapGiteaReviewerStates'];
const states = binding<(...args: [...Parameters<States>, typeof order]) => ReturnType<States>>('forges.teaStates');
export const mapGiteaReviewerStates: States = (reviews, requested, identity) => states(reviews, requested, identity, order);
const live = binding<{
  (...args: Parameters<Api['liveIssueSummary']>): ReturnType<Api['liveIssueSummary']>;
  (...args: [...Parameters<Api['liveChangeRequestSummary']>, true]): ReturnType<Api['liveChangeRequestSummary']>;
}>('forges.teaLive');
export const liveIssueSummary: Api['liveIssueSummary'] = (ref, raw) => live(ref, raw);
export const liveChangeRequestSummary: Api['liveChangeRequestSummary'] = (ref, raw, ci) => live(ref, raw, ci, true);
