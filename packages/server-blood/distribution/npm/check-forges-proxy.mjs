import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/source-control/${name}.js`)));
const { createExtensionProvider } = await load('extension-provider');
const { createOutboundHandles } = await load('outbound-handles');
const out = [];
const handles = createOutboundHandles({ fetch: async () => new Response('denied', { status: 401 }) });
const guest = { name: 'Fixture', id: 'fixture', service: { provides: ['source-control'] }, sourceControl: {},
  packageRoot: 'offline', capabilityGrants: ['service'] };
const instance = 'https://forge.invalid';
const descriptor = { id: 'ext-fixture', label: 'Fixture', instance: { defaultInstances: [instance] },
  presentation: { features: {}, instances: {} }, capabilities: { reviewThreads: {} }, limits: { commentMaxLength: 100 },
  extension: { token: { scheme: 'bearer', header: 'Authorization' } }, settings: [], authMethods: { pat: true, cli: false } };
const account = { id: 'key', credentialId: 'key', token: 'private-test-value', user: { id: 8, login: 'example' },
  providerUserId: 'uid', credentialRevision: 4, status: 'valid' };
const store = {
  readAccount: async () => account,
  readInstance: async () => ({ accounts: [account], activeAccountId: 'key' }),
  activate: async () => true,
};
let current = guest;
let reply = { ok: true, data: { supported: true } };
let upstream = false;
let last;
const provider = createExtensionProvider({ descriptor, guest, currentGuest: async () => current, store, handles,
  reconcile: () => out.push('reconcile'), events: {}, persistPath: '/private-fixture',
  proxy: async request => {
    assert(!request.body.includes(account.token));
    const body = JSON.parse(request.body);
    last = body.session.handle;
    assert.equal(handles.refusal(last), null);
    out.push([request.path, request.timeoutMs, body.method, body.session.user, body.input]);
    if (upstream) await handles.serve({ bearer: last, body: { method: 'GET', path: '/test' } });
    return { status: 200, body: JSON.stringify(reply) };
  },
});
assert.equal(provider.descriptor, descriptor);
out.push(await provider.auth.capabilities({ instance }));
assert.equal(handles.refusal(last).body.error.code, 'HANDLE_UNKNOWN');
const session = await provider.auth.resolveAccount({ instance });
const context = { repositoryId: 'repo', provider: descriptor.id, instance };
const read = () => provider.resources.listIssues({ session, context });
const rejected = async operation => assert.rejects(operation, error => {
  out.push([error.message, error.status, error.code, error.kind, error.sourceControlIdentity,
    error.sourceControlPersistedAccount, provider.mutations.classifyError(error)]);
  return true;
});
reply = { ok: false, error: { status: 401, message: 'denied' } };
await rejected(read());
upstream = true;
await rejected(read());
upstream = false;
await rejected(provider.resources.listIssues({ session, revision: 'invalid' }));
const project = { id: 'p', owner: 'org', name: 'app' };
const headSha = 'a'.repeat(40);
reply = { ok: true, data: { sourceProject: project, targetProject: project, classification: 'same-repository',
  headSha, headRef: 'refs/heads/feature', endpoint: `${instance}/org/app.git` } };
const source = () => provider.resources.resolveChangeRequestSource({ session, context, directory: '/offline',
  remote: 'origin', project, number: 7, expectedHeadSha: headSha.toUpperCase(), requestedRemoteName: 'fork' });
const result = await source();
assert.equal(result.context, context);
assert(Object.isFrozen(result));
out.push(result);
reply.data.endpoint = 'https://other.invalid/org/app.git';
await rejected(source());
current = null;
await rejected(read());
for (const status of [0, 204, 403, 502]) out.push(provider.mutations.classifyError({ sourceControlOutbound: [{ method: 'POST', status }] }));
provider.dispose();
await rejected(provider.auth.activate({ instance, accountId: 'key' }));
console.log(JSON.stringify(out));
