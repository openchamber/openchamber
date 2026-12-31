import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(resolve(process.argv[2], 'lib/source-control/index.js'));
const { isDiskPathRemoteUrl, redactRemoteUrl, fingerprintRemoteUrl, redactSensitiveText } = require('./url-redaction.js');
const { savedAuxiliaryGrant, carriedOverAuxiliaryGrant } = require('./saved-auxiliary-grant.js');
const { createOAuthFlowRegistry } = require('./oauth-flow-registry.js');
const { createLinkedReadContextValidator } = require('./linked-read-context.js');
const cases = ['https://foo:bar@EXAMPLE.test/a/?x=b#test', 'git@HOST:owner/project.git?query', '/tmp/project',
  'file:///local', 'C:/path', 'C:\\path', 'broken://host:xx/a', 'ssh://user@HOST:2222/x/'];
const summary = cases.map(text => [redactRemoteUrl(text), fingerprintRemoteUrl(text), isDiskPathRemoteUrl(text),
  isDiskPathRemoteUrl(text, 'win32'), redactSensitiveText(`authorization: bearer test (${text}).`)]);
const remote = 'https://host.example/path';
const old = `${remote}/info/lfs`;
const current = `${remote}.git/info/lfs`;
const entry = { kind: 'lfs', readiness: 'ready', mode: 'system',
  endpoint: { displayUrl: old, fingerprint: fingerprintRemoteUrl(old) } };
assert.equal(savedAuxiliaryGrant([entry], 'lfs', old), entry);
assert.equal(carriedOverAuxiliaryGrant([entry], 'lfs', current, remote), entry);
assert.equal(savedAuxiliaryGrant([entry], 'lfs', current, remote), entry);
entry.readiness = 'confirmation-required';
assert.equal(savedAuxiliaryGrant([entry], 'lfs', current, remote), null);
assert.equal(savedAuxiliaryGrant([entry], 'lfs', current, `${remote}.git`), undefined);
let now = 100;
const flows = createOAuthFlowRegistry({ now: () => now, maxEntries: 1, maxTtlMs: 2000 });
const account = { instance: 'https://gitlab.example', provider: 'gitlab' };
const registration = { ...account, deviceCode: 'test', clientId: 'offline', expiresIn: 4 };
const flow = flows.register(registration);
assert.match(flow.flowId, /^oauth_[\w-]{43}$/);
assert.equal(flow.expiresAt, 2100);
assert.throws(() => flows.register(registration), { code: 'SOURCE_CONTROL_OAUTH_FLOW_CAPACITY' });
assert.throws(() => flows.acquire(flow), { code: 'SOURCE_CONTROL_OAUTH_FLOW_UNAVAILABLE' });
const identity = { ...flow, ...account };
summary.push(flows.acquire(identity));
assert.throws(() => flows.acquire(identity), { code: 'SOURCE_CONTROL_OAUTH_FLOW_BUSY' });
assert.equal(flows.release(flow.flowId), true);
flows.acquire(identity);
now = 2100;
assert.equal(flows.release(flow.flowId), false);
assert.equal(flows.consume(flow.flowId), false);
const bound = {};
const input = { ...account, directory: ' /project ', accountId: ' alice ', linked: true };
let remotes = [];
const validate = createLinkedReadContextValidator({
  validateBound: async data => { assert.equal(data, bound); return bound; },
  resolveRepository: async path => {
    assert.equal(path, '/project');
    return { supported: true, repositoryId: 'r1', remotes };
  },
});
assert.equal(await validate(bound), bound);
summary.push(await validate(input));
remotes = [{}];
await assert.rejects(validate(input), { code: 'SOURCE_CONTROL_BINDING_CONTEXT_MISMATCH', status: 409 });
await assert.rejects(validate({ ...input, accountId: '' }), { code: 'INVALID_SOURCE_CONTROL_READ_CONTEXT', status: 400 });
console.log(JSON.stringify(summary));
