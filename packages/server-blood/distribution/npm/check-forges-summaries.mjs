import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(resolve(process.argv[2], 'lib/gitlab/index.js'));
const live = require('./live-summaries.js');
const refs = require('./references.js');
const review = require('./review-summaries.js');
const { createReferenceCandidates } = require('../gitea/reference-candidates.js');
const out = [];
const project = { id: 8, owner: 'org', name: 'app', url: 'https://gitlab.example/org/app' };
const ref = { owner: project.owner, repo: project.name, number: 7 };
for (const status of ['success', 'canceled', 'manual', 'unknown', '']) {
  const raw = { iid: 42, state: 'opened', head_pipeline: { status }, source_project_id: 8, target_project_id: 8,
    user_notes_count: 0, detailed_merge_status: 'mergeable', source_branch: 'dev', has_conflicts: !status };
  out.push(live.liveMergeRequestSummary(ref, raw), live.liveIssueSummary(ref, raw));
}
const note = { system: true, body: 'mentioned in issue #8, merge request other!12, issue #0', author: { username: 'test' } };
const links = await refs.readIssueReferences({ IssueNotes: { all: async (...args) => {
  out.push(args);
  return [note, { ...note, body: 'mentioned in issue org/third#1', created_at: '2021' }];
} } }, project, 42, project.url);
assert.equal(links.length, 3);
assert.equal(links[0].author, links[1].author);
const enriched = refs.withReferences(project, links);
assert.notEqual(enriched.references, links);
assert.equal(enriched.references[0], links[0]);
out.push(links);
const approval = { user: { username: 'test', avatarUrl: 'url' }, approved_at: '2020' };
for (const approved_by of [null, [], [null], [approval, approval]]) {
  const client = { MergeRequestApprovals: { showConfiguration: async (...args) => { out.push(args); return { approved_by }; } } };
  out.push(review.reviewField(await review.readReviewSummaries(client, project, 42)));
}
const primary = { project, raw: { id: 8 } };
const upstream = { project: { ...project, owner: 'upstream' }, raw: { id: 1 } };
const pull = { pull_request: { merged: true }, repository: { id: '1' } };
const malformed = new Error('injected');
const candidates = createReferenceCandidates({
  network: async (...args) => { out.push(args); return { primary, targets: [primary, upstream] }; },
  readCurrentLogin: async () => 'test',
  repoPath: p => `/repos/${p.owner}/${p.name}`,
  malformed: () => malformed,
  client: { page: async (...args) => { out.push(args); return { items: [pull, {}, null], hasMore: false }; }, get: async () => null },
});
for (const [kind, people, state] of [['issue', 'created', 'all'], ['pull', 'any', 'open'], ['pull', 'reviewRequested', 'merged'], ['pull', 'assigned', 'closed']]) {
  const page = await candidates.listReferenceCandidates('/test', { remote: 'origin', kind, people, state, page: 2 });
  assert.equal(page.entries[0].raw, pull);
  out.push(page);
}
await assert.rejects(candidates.readPullDetail(project, 42), error => error === malformed);
console.log(JSON.stringify(out));
