import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/gitlab/${name}.js`)));
const api = await load('mappers');
const extra = await load('context-extras');
const instance = 'https://gitlab.example';
const identity = { provider: 'gitlab', instance };
const author = { id: 21, username: 'developer', public_email: 'dev@example.invalid', email: 'private@example.invalid' };
const raw = { id: 2, path_with_namespace: 'group/sub/app', web_url: 'http://gitlab.example/group/sub/app',
  http_url_to_repo: 'http://gitlab.example/group/sub/app.git', ssh_url_to_repo: 'git@gitlab.example:group/sub/app.git' };
const project = api.mapGitLabProject(raw, identity, 'origin');
assert(project);
assert.equal(project.url, 'https://gitlab.example/group/sub/app');
assert.equal(api.mapGitLabProject({ ...raw, web_url: 'https://other.invalid/app' }, identity), null);
const out = [project, api.mapGitLabUser(author, identity)];
const item = { iid: 42, title: 'Update', web_url: project.url, state: 'locked', author, labels: ['label', { name: 'bug', color: '#fff' }],
  source_branch: 'work', target_branch: 'main', diff_refs: { head_sha: 'abc' }, assignees: [author, null], merge_status: 'can_be_merged' };
const mr = api.mapGitLabMergeRequest(item, identity, project);
assert.equal(mr.project, project);
out.push(mr, api.mapGitLabIssue(item, identity, project), api.mapGitLabIssue({ ...item, issue_type: 'incident' }, identity, project));
out.push(api.mapGitLabNote({ id: 4, body: '', author, position: { old_path: 'file', new_line: 0 },
  discussionThread: { id: 'thread', first: true, canReply: false } }, identity));
out.push(api.mapGitLabVerdictNote({ system: true, body: ' APPROVED THIS MERGE REQUEST ', author }, identity, project.url));
out.push(api.mapGitLabCommit({ id: 'c', title: 'patch', created_at: 'date' }), api.mapGitLabDiff({ old_path: 'file', diff: '+a\n-b\n+c' }));
for (const status of ['success', 'failed', 'scheduled']) {
  const jobs = ['failed', 'running', 'manual', 'skipped', 'other'].map(status => ({ status, allow_failure: true, name: status }));
  out.push(api.mapGitLabCI({ id: 22, status }, jobs, identity));
}
const calls = [];
const client = { MergeRequests: {
  requester: { post: async (...args) => {
    calls.push(args);
    return { body: { data: { project: { mergeRequest: { diffStats: [{ path: 'file', additions: 2, deletions: 1 }] } } } } };
  } },
  showReviewers: async () => [{ user: author, state: 'requested_changes' }, { user: author, state: 'approved' }],
} };
const stats = await extra.readDiffStats(client, project, 42);
assert(stats instanceof Map);
out.push([...stats], calls, await extra.readReviewerStates(client, project.id, 42, {}, identity));
client.MergeRequests.showReviewers = async () => [{ state: 'unknown' }];
assert.equal(await extra.readReviewerStates(client, project.id, 42, {}, identity), undefined);
out.push(await extra.readReviewerStates(client, project.id, 42, { approvals: { approved_by: [author] } }, identity));
console.log(JSON.stringify(out));
