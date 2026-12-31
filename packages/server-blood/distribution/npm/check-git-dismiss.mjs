import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`)));
const tea = await load('gitea/review-dismiss');
const lab = await load('gitlab/review-dismiss');
const { reviewDismissalEntries } = await load('gitlab/review-dismiss-mutation');
const { createPeopleReader } = await load('gitea/people');
const trace = [];
const project = { owner: 'org', name: 'project' };
const identity = {};
const people = createPeopleReader({
  identity, async network() { return { target: { project } }; },
  async repoUsers(repo, role) { assert.equal(repo, project); trace.push(role); return [null, { username: 'name', id: 2 }]; },
  mapUser(user, who) { assert.equal(who, identity); return user; },
});
trace.push(await people.listReviewerCandidates('/', null, null, { role: 'assignee' }));
const client = {
  async post(...args) { assert.equal(this, client); trace.push(args); },
  async get(url) { trace.push(url); return { id: 3, dismissed: false, state: 'DISMISSED' }; },
};
await tea.dismissReview(client, '/reviews', { reviewId: '1/2', dismissed: false });
for (const id of ['3', '4']) trace.push(await tea.reconcileReviewDismiss(client, '/reviews', id, true));
let approved = true;
const api = {
  async unapprove(...args) { assert.equal(this, api); trace.push(args); },
  async showConfiguration(...args) { assert.equal(this, api); trace.push(args); return { user_has_approved: approved }; },
};
const gitlab = { MergeRequestApprovals: api };
const target = { projectId: 'repo', number: 2 };
const first = await lab.reconcileReviewDismiss(gitlab, target);
assert.equal(first, await lab.reconcileReviewDismiss(gitlab, target));
await assert.rejects(lab.dismissReview(gitlab, target), /did not confirm/);
approved = false;
trace.push(await lab.dismissReview(gitlab, target));
const failure = new Error();
const routes = reviewDismissalEntries({}, message => { trace.push(message); return failure; });
const dismiss = routes['/pr/review/dismiss'];
assert.throws(() => dismiss.normalize({ dismissed: false }, { target }), cause => cause === failure);
const normalized = dismiss.normalize({}, { target });
trace.push(normalized);
const result = Promise.resolve({});
assert.equal(dismiss.perform({ dismissReview({ providerTarget }) {
  assert.equal(providerTarget, target);
  return result;
} }, normalized, { providerTarget: target }), result);
console.log(JSON.stringify(trace));
