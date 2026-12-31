import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/gitlab/${name}.js`)));
const { createGitLabResourceService } = await load('resources');
const { createGitLabClient, createGitLabDownloader } = await load('client');
const origin = 'https://gitlab.example';
const path = 'group/app';
const user = { id: 21, username: 'developer' };
const project = { id: 2, path_with_namespace: path, web_url: `${origin}/${path}`, http_url_to_repo: `${origin}/${path}.git`, default_branch: 'main' };
const sha = 'a'.repeat(40);
const mr = { iid: 42, title: 'Update', web_url: `${origin}/${path}/-/merge_requests/42`, state: 'opened', author: user, labels: ['bug'],
  source_branch: 'work', target_branch: 'main', draft: false, source_project_id: 2, target_project_id: 2,
  diff_refs: { head_sha: sha, start_sha: sha, base_sha: 'b'.repeat(40) }, reviewers: [user], head_pipeline: { id: 1, status: 'failed' } };
const note = { id: 14, body: 'review', created_at: 'date', author: user, type: 'DiffNote', resolvable: true, resolved: true,
  position: { new_path: 'file', new_line: 2, head_sha: sha, line_range: { start: { new_line: 1 } } } };
const diff = { old_path: 'previous', new_path: 'file', diff: '@@ -1,2 +1,2 @@\n first\n-old\n+new\n' };
const calls = [];
const result = [];
const fetch = async request => {
  const url = new URL(request.url);
  const route = decodeURIComponent(url.pathname);
  const body = await request.text();
  calls.push([request.method, route, url.search, body, request.headers.get('range')]);
  if (route.includes('/uploads/')) return new Response('range', { status: 206 });
  if (route.endsWith('/user')) return Response.json(user);
  if (route.endsWith('/graphql')) return Response.json({ data: { project: { mergeRequest: {
    discussions: { nodes: [{ id: 'gid://gitlab/Discussion/test', notes: { nodes: [{ userPermissions: { resolveNote: true } }] } }] },
  } } } });
  if (route.endsWith('/discussions')) return Response.json([{ id: 'test', notes: [note] },
    { id: 'outdated', notes: [{ ...note, position: { ...note.position, head_sha: 'old' } }] }]);
  if (route.endsWith('/draft_notes')) return Response.json(request.method === 'POST' ? { id: 1 } : [{ id: 5, note: 'pending', position: note.position }]);
  if (route.endsWith('/diffs')) return Response.json([diff]);
  if (route.endsWith('/raw')) return new Response(route.includes('previous') ? 'original' : 'modified');
  if (route.endsWith('/jobs')) return Response.json([{ id: 8, name: 'lint', status: 'failed' }]);
  if (route.endsWith('/notes')) return Response.json([note]);
  if (route.endsWith('/notes/14')) return Response.json({ ...note, noteable_iid: 4 });
  if (route.endsWith('/merge_requests') || route.endsWith('/issues')) return Response.json([mr]);
  if (route.endsWith('/merge_requests/42') || route.endsWith('/issues/42')) return Response.json(mr);
  if (route.endsWith(`/projects/${path}`) || route.endsWith('/projects/2')) return Response.json(project);
  throw new Error(`Unexpected ${route}`);
};
const config = { origin, token: 'offline', fetch };
const client = createGitLabClient(config);
const resolveProjects = async (...args) => {
  calls.push(['projects', ...args]);
  return { projects: [{ projectPath: path, remoteName: 'origin' }] };
};
const api = createGitLabResourceService({ origin, client, download: createGitLabDownloader(config), resolveProjects,
  canonicalReads: true, providerUserId: 'gitlab#21' });
const dir = '/offline';
const context = { directory: dir, repositoryId: 'id', primaryRemote: 'origin', bindingRevision: 7 };
const target = { project: { owner: 'group', name: 'app' }, number: 42, headSha: sha };
const resolved = await api.resolveChangeRequestMutation(context, target);
const input = { providerTarget: resolved.providerTarget, expectedTarget: resolved.target, targetProject: resolved.target.project };
result.push(resolved, await api.changeRequestStatus(dir, 'work'), await api.listChangeRequests(dir, { people: 'reviewRequested', labels: ['bug'] }),
  await api.listIssues(dir, { state: 'merged' }), await api.changeRequestPatch(dir, 42),
  await api.changeRequestFileContents(dir, 42, { path: 'file', previousPath: 'previous' }),
  await api.changeRequestContext(dir, 42, { includeCIDetails: true }), await api.issueComments(dir, 42));
const review = await api.reviewState(dir, 42);
assert.equal(review.threads[0].canResolve, true);
assert.equal(review.threads[1].canReply, false);
assert.equal(review.threads[1].line, null);
const ref = { owner: 'group', repo: 'app', number: 42 };
result.push(review, await api.liveSummaries({ refs: [ref], issueRefs: [ref], details: true }),
  await api.addReviewComment({ ...input, body: 'test', position: { path: 'file', line: 2, side: 'new', startLine: 1 } }),
  await api.reconcileSetMutation(input.providerTarget, 'change-request-reviewers', ['21']),
  await api.reconcileChangeRequestMutation(input.providerTarget, 'change-request-draft'));
await assert.rejects(api.deleteChangeRequestComment({ ...input, commentId: '14' }), { status: 409 });
await assert.rejects(api.listIssues(dir, { labels: ['a,b'] }), { status: 400 });
await assert.rejects(api.resolveChangeRequestMutation(context, { ...target, headSha: 'changed' }), { status: 409 });
await assert.rejects(api.changeRequestPatch(dir, 42, { project: { owner: 'other', name: 'app' } }), { status: 404 });
const stream = await api.readUpload(dir, target.project, 'origin', { secret: 'offline', filename: 'é %.md', range: 'bytes=2-6' });
assert.equal(stream.status, 206);
assert.equal(await stream.text(), 'range');
console.log(JSON.stringify([result, calls]));
