import { binding } from '../../native.js';
import { normalizeGitLabInstance } from './instance.js';
import { parseGitLabRemoteUrl, parseGitLabSshProjectPath } from './repo.js';
import type { GitLabMappedMergeRequest, GitLabMappedIssue } from '../../../contracts/lib/gitlab/mappers.js';
export type * from '../../../contracts/lib/gitlab/mappers.js';
type Api = typeof import('../../../contracts/lib/gitlab/mappers.js');
export const mapGitLabUser = binding<Api['mapGitLabUser']>('forges.labUser');
export const mapGitLabCommit = binding<Api['mapGitLabCommit']>('forges.labCommit');
export const mapGitLabDiff = binding<Api['mapGitLabDiff']>('forges.labDiff');
export const mapGitLabCI = binding<Api['mapGitLabCI']>('forges.labCi');
const helpers = { normalize: normalizeGitLabInstance, parse: parseGitLabRemoteUrl, ssh: parseGitLabSshProjectPath };
type Project = Api['mapGitLabProject'];
const project = binding<(...args: [...Parameters<Project>, typeof helpers]) => ReturnType<Project>>('forges.labProject');
export const mapGitLabProject: Project = (raw, identity, remote) => project(raw, identity, remote, helpers);
type Item = Parameters<Api['mapGitLabIssue']>;
const item = binding<{
  <T>(raw: Item[0], identity: Item[1], repo: T, merge: true): GitLabMappedMergeRequest<T> | null;
  <T>(raw: Item[0], identity: Item[1], repo: T, merge: false): GitLabMappedIssue<T> | null;
}>('forges.labItem');
export const mapGitLabIssue: Api['mapGitLabIssue'] = (raw, identity, repo) => item(raw, identity, repo, false);
export const mapGitLabMergeRequest: Api['mapGitLabMergeRequest'] = (raw, identity, repo) => item(raw, identity, repo, true);
const note = binding<{
  (...args: [...Parameters<Api['mapGitLabNote']>, false]): ReturnType<Api['mapGitLabNote']>;
  (...args: [...Parameters<Api['mapGitLabVerdictNote']>, true]): ReturnType<Api['mapGitLabVerdictNote']>;
}>('forges.labNote');
export const mapGitLabNote: Api['mapGitLabNote'] = (raw, identity, url = '') => note(raw, identity, url, false);
export const mapGitLabVerdictNote: Api['mapGitLabVerdictNote'] = (raw, identity, url = '') => note(raw, identity, url, true);
