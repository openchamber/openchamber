import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(resolve(process.argv[2], 'lib/gerrit/index.js'));
const api = require('./mappers.js');
const { fixtures, ORIGIN } = require('./fixtures/fake-fetch.js');
const identity = { provider: 'gerrit', instance: ORIGIN, accountId: 'test' };
const out = [];
for (const raw of [fixtures.change, fixtures.topLevelChange, ...fixtures.statusQuery, null, {}, { _number: 0 }]) {
  const project = api.mapGerritProject(raw?.project, identity, { defaultBranch: 'main', remoteName: 'origin' });
  const change = api.mapGerritChange(raw, identity, project);
  if (change) assert.equal(change.project, project);
  out.push(project, change, api.liveChangeSummary({ owner: 'org', repo: 'app' }, raw), api.mapGerritRevisions(raw, identity),
    api.mapGerritReviewerStates(raw, identity), api.mapGerritVoteLabels(raw, identity), api.mapGerritSubmitRequirements(raw));
}
assert(out[1]);
out.push(api.mapGerritFiles(fixtures.files), api.mapGerritUser(fixtures.accountSelf, identity));
for (const message of fixtures.change.messages) out.push(api.mapGerritMessage(message, identity, 'url'));
for (const [path, comments] of Object.entries(fixtures.comments)) {
  for (const comment of comments) out.push(api.mapGerritInlineComment(path, comment, identity, 'url'));
}
for (const raw of [fixtures.related, fixtures.relatedNone]) {
  out.push(api.mapGerritRelatedStack(raw, { origin: ORIGIN, project: 'platform/app', base: 'main' }));
}
out.push(api.changePath('org/app', 42), api.patchsetRef(101, 3), api.changeState('MERGED'));
for (const date of ['2026-03-01 01:02:03.4', '2026-03-01 01:02:03.123456', 'invalid']) out.push(api.gerritTimestamp(date));
const patch = api.diffOfPatch(Buffer.from(fixtures.patch, 'base64').toString());
const split = api.splitUnifiedDiff(patch);
assert(split instanceof Map);
out.push(patch, [...split]);
console.log(JSON.stringify(out));
