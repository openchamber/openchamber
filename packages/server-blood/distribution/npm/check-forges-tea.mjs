import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(resolve(process.argv[2], 'lib/gitea/index.js'));
const api = require('./mappers.js');
const review = require('./review-summaries.js');
const { fixtures: f, ORIGIN } = require('./fixtures/fake-fetch.js');
const identity = { provider: 'gitea', instance: ORIGIN, accountId: 'offline' };
const project = api.mapGiteaRepo(f.upstreamRepo, identity, 'origin');
assert(project);
const ref = { owner: project.owner, repo: project.name };
const out = [project, api.mapGiteaUser(f.user, identity), api.mapGiteaIssue(f.issue, identity, project), api.liveIssueSummary(ref, f.issue)];
for (const raw of [f.forkPull, f.forkPull_1_21, f.closedPull_1_21]) {
  const pull = api.mapGiteaPull(raw, identity, project);
  assert.equal(pull.project, project);
  out.push(pull, api.branchRepoId(raw.head));
  for (const combined of [f.combinedStatus, f.combinedStatusWarning, f.combinedStatusEmpty]) {
    const ci = api.mapGiteaCI(combined, identity);
    out.push(ci, api.liveChangeRequestSummary(ref, raw, ci));
  }
}
for (const title of [' WIP: example', ' [WiP]   title', 'work']) out.push(api.isDraftTitle(title), api.asDraftTitle(title), api.asReadyTitle(title));
for (const row of f.comments) out.push(api.mapGiteaComment(row, identity, 'url', row.user?.login));
for (const row of f.reviewComments) out.push(api.mapGiteaReviewComment(row, identity));
for (const row of f.reviews) out.push(api.mapGiteaReviewBody(row, identity), api.SUBMITTED_REVIEW_STATES.has(row.state));
for (const rows of [f.reviews, [null], [{ id: 2, state: 'REQUEST_REVIEW' }], [...f.reviews, null]]) {
  out.push(review.readReviewContext(rows, [f.user], identity, 'url'));
}
for (const admin of [true, false, null]) out.push(review.canDismissReviews({ permissions: { admin } }, 'open'));
out.push(f.commits.map(api.mapGiteaCommit), f.mixedFiles.map(api.mapGiteaChangedFile), [...api.splitUnifiedDiff(f.mixedDiff)]);
console.log(JSON.stringify(out));
