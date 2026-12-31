import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(resolve(root, `${name}.js`)));
const rules = await load('source-control/mutation-classification');
const { MUTATION_ROUTES } = await load('source-control/mutation-routes');
const results = [MUTATION_ROUTES];
const error = Object.assign(new Error(), { status: 501, cause: { response: { status: 409 } } });
assert.equal(rules.classifyMutationError(error), 'failed');
assert.equal(error.status, 501);
assert.equal(rules.notApplied(error), error);
assert.equal(rules.classifyNotAppliedMutationError(error), 'failed');
const undecided = new Error();
assert.equal(rules.classifyNotAppliedMutationError(undecided), 'outcome-unknown');
rules.notApplied(undecided);
assert.equal(rules.classifyNotAppliedMutationError(undecided), 'failed');
for (const value of [null, { response: { status: 422 } }, { status: 404, code: 'SOURCE_CONTROL_CONFLICT' },
  { cause: { response: { status: 503 } }, status: 401 }, { status: '401' }]) {
  results.push(rules.upstreamStatusOf(value), rules.classifyMutationError(value), value?.status);
}
const { parseGitLabUser } = await load('gitlab/user');
assert.throws(() => parseGitLabUser({ id: -1, username: 'me' }), /Invalid GitLab/);
const user = parseGitLabUser({ id: 8, username: ' me ', avatar_url: 'avatar', email: 'mail', name: 'Me' });
const { accountView, cliAccountView } = await load('gitlab/account-views');
const account = { id: 'key', credentialRevision: 7, providerUserId: 'site#8', user, scope: 'api', status: 'invalid' };
results.push(cliAccountView('site', user, true), accountView('site', account, false, [account, { ...account, status: 'valid' }]));
const inputs = await load('source-control/binding-input');
const custom = new Error('test');
assert.throws(() => inputs.requiredString('', 'input', () => custom), e => e === custom);
assert.throws(() => inputs.assertExactStrings({ id: ' x ' }, ['id']), { status: 400, code: 'INVALID_SOURCE_CONTROL_BINDING' });
assert.throws(() => inputs.assertMutationContextObject([]), { code: 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT' });
const { requestedInstance, insecureHttpGate } = await load('source-control/request-instance');
const { giteaDescriptor } = await load('gitea/descriptor');
const instance = requestedInstance(giteaDescriptor);
const next = Symbol('next');
const response = { status(code) { results.push(code); return this; }, json(value) { results.push(value); return value.code; } };
const handler = insecureHttpGate({ label: 'Gitea', requestInstance: instance, implementation: async () => ({
  auth: { listInstances: async () => ['http://known.lan'] },
}) });
for (const host of ['http://unknown.lan', 'http://known.lan', 'https://example.org']) {
  const result = await handler({ query: { instance: host } }, response, () => next);
  assert.equal(result, host === 'http://unknown.lan' ? 'SOURCE_CONTROL_INSECURE_HTTP_UNCONFIRMED' : next);
}
console.log(createHash('sha256').update(JSON.stringify(results)).digest('hex'));
