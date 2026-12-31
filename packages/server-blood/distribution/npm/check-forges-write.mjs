import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(resolve(process.argv[2], 'lib/gitlab/index.js'));
const { gitlabItemFlags, gitlabBranchFlags, gitlabItemWrites } = require('./item-writes.js');
const { giteaItemWrites, giteaBranchFlags } = require('../gitea/item-writes.js');
const { changeRequestWriteEntries } = require('./change-request-writes.js');
const log = [];
for (const level of [null, 14, 15, 29, 30]) {
  const project = { permissions: { group_access: { access_level: level }, push: level === 30 } };
  log.push(gitlabItemFlags({ id: 2 }, project), gitlabBranchFlags({}, project), giteaBranchFlags(project));
}
const invalid = new Error('injected');
const routes = changeRequestWriteEntries(s => s.trim(), () => invalid);
const target = { number: 2, headSha: 'a'.repeat(40), project: { id: 3 } };
const providerTarget = { projectId: '3', number: 2 };
const base = routes['/pr/base'];
const rebase = routes['/pr/rebase'];
log.push(base.normalize({ base: ' main ' }, { target }));
assert.throws(() => base.normalize({ base: 'x'.repeat(257) }, { target }), error => error === invalid);
assert.throws(() => rebase.normalize({ expectedHeadSha: 'b'.repeat(40) }, { target }), error => error === invalid);
const normalized = rebase.normalize({ expectedHeadSha: target.headSha }, { target });
assert.throws(() => rebase.perform({}, normalized, { target: {}, providerTarget }), { status: 409 });
const receipt = Promise.resolve({});
assert.equal(rebase.perform({ rebaseChangeRequest: payload => {
  assert.equal(payload.providerTarget, providerTarget);
  return receipt;
} }, normalized, { target, providerTarget }), receipt);
const issue = { number: 2, assignees: [{ id: '5' }] };
const lab = gitlabItemWrites({
  client: { Issues: { edit: async (...args) => { log.push(args); return issue; }, show: async () => issue } },
  showProject: async () => ({ project: target.project }), requireIssue: raw => raw,
});
await lab.setIssueAssignees({ assignees: ['5'], providerTarget });
await assert.rejects(lab.setIssueAssignees({ assignees: ['9'], providerTarget }), /unexpected assignee/);
log.push(await lab.reconcileIssueAssignees(providerTarget, ['5']));
const tea = giteaItemWrites({
  client: {
    get: async () => ({ assignees: [{ id: 5, login: 'test' }] }),
    patch: async (url, body) => { log.push([url, body]); return { number: 2, assignees: body.assignees.map(username => ({ username })) }; },
  },
  repoUsers: async (...args) => { log.push(args); return [{ id: 6, login: 'other' }]; },
  targetRepo: () => target.project, projectOfTarget: () => target.project, repoPath: () => '/repo',
  requireIssue: raw => raw, malformed: () => invalid, providerLabel: 'Forgejo',
});
await tea.setIssueAssignees({ providerTarget, assignees: ['5', 'name'] });
await tea.setIssueAssignees({ providerTarget, assignees: ['6'] });
await assert.rejects(tea.setIssueAssignees({ providerTarget, assignees: ['7'] }), { status: 422 });
console.log(JSON.stringify(log));
