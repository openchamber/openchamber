import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
const express = createRequire(resolve(process.argv[2], 'lib/source-control/provider-routes.js'))('express');
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/source-control/${name}.js`)));
const { registerSourceControlRoutes } = await load('routes');
const { registerProviderRoutes } = await load('provider-routes');
const { createAccountEvents } = await load('provider-registry');
const { sourceControlProviderDescriptors } = await load('provider-descriptors');
const provider = 'gitlab';
const descriptor = sourceControlProviderDescriptors.get(provider);
const entry = { ...descriptor, authMethods: { ...descriptor.authMethods, device: true }, capabilities: {
  ...descriptor.capabilities, uploads: true, revisions: true, reviewThreads: { start: false },
} };
const instance = 'https://code.invalid';
const account = { instance, provider, accountId: 'offline' };
const context = { ...account, directory: '/offline', repositoryId: 'repo', bindingRevision: 7, primaryRemote: 'origin' };
const session = { ...account, providerUserId: `${instance}#17`, credentialRevision: 1 };
const output = [];
const calls = [];
const events = createAccountEvents();
let attempts = 0;
let reads = 0;
let cancelled = false;
const streaming = Promise.withResolvers();
const disconnected = Promise.withResolvers();
let failure;
let previous;
const impl = {
  descriptor: entry,
  classifyFailure: () => 'temporarily-unavailable',
  auth: {
    listConnectedAccounts: async () => [],
    listInstances: async () => [instance, instance],
    listSshHosts: async () => [{ instance, sshUrl: 'ssh://git@code.invalid' }],
    capabilities: async options => ({ dynamic: options.noDeviceGrant }),
    status: async () => ({ connected: true }),
    resolveAccount: async () => session,
    invalidateAccount: async input => calls.push(['invalidate', input]),
    startDeviceFlow: async () => ({ flow: { deviceCode: 'test-device', clientId: 'test-client', expiresIn: 100 }, result: { status: 'started' } }),
    async completeDeviceFlow(input, { consume }) {
      assert.equal(input.deviceCode, 'test-device');
      if (++attempts === 1) return { pending: true, body: { pending: true } };
      consume();
      return { pending: false, body: { connected: true } };
    },
    connectToken: async () => { throw Object.assign(new Error('invalid'), { kind: 'invalid-token' }); },
  },
  resources: {
    async changeRequestStatus({ session: actual }) {
      assert.equal(session, actual);
      reads++;
      if (failure) throw failure;
      return { reads, fetchedAt: Date.now() };
    },
    listChangeRequests: async ({ page, labels, state, people, query, context: trusted }) => ({ page, labels, state, people, query, trusted }),
    changeRequestContext: async ({ revision, number, project }) => ({ revision, number, project }),
    async readChangeRequestPatch(input) {
      if (failure) throw failure;
      assert.equal(input.session, session);
      return { revision: input.revision, linked: input.linked, number: input.number };
    },
    async readUpload({ range, filename, signal }) {
      assert.equal(range, 'bytes=0-2');
      assert(!signal.aborted);
      if (filename === 'interrupt.png') {
        signal.addEventListener('abort', () => disconnected.resolve(), { once: true });
        streaming.resolve();
        await disconnected.promise;
        throw signal.reason;
      }
      if (filename === 'bad.png') return new Response(new ReadableStream({ cancel() { cancelled = true; } }),
        { headers: { 'Content-Type': 'text/html' } });
      return new Response(new Uint8Array([0, 3, 5]), { status: 206, headers: {
        'Content-Range': 'bytes 0-2/6', 'Content-Type': 'application/octet-stream', 'x-private': 'discard',
      } });
    },
  },
  mutations: {
    routes: ['/pr/create'],
    prepare: () => ({ kind: 'create', input: { title: 'test' }, digest: () => 'a'.repeat(64) }),
    resolveTarget: async ({ context }) => ({ target: { repositoryId: context.repositoryId, bindingRevision: 7, primaryRemote: 'origin',
      project: { id: 'group/repo', ...context.target.project } } }),
    perform: async () => { calls.push('perform'); return { number: 42 }; },
    afterSuccess: async () => calls.push('after'),
  },
};
const providers = {
  list: () => [entry], describe: id => id === provider ? entry : null, implementation: async () => impl, events,
};
const app = express();
app.use(express.json());
const configRoot = await mkdtemp(`${tmpdir()}/forge-http-`);
const options = {
  configRoot, providers,
  bindingService: {
    get: async directory => ({ directory }),
    resolveContext: async () => { throw Object.assign(new Error('stale'), { code: 'SOURCE_CONTROL_BINDING_CONFLICT', current: { revision: 3 } }); },
    configureTransportBinding: async body => body,
    accountUnavailable: async value => { assert.equal(value, account); calls.push('unavailable'); },
    validateReadContext: async () => context,
    validateMutationContext: async body => ({ ...context, idempotencyKey: 'key', target: body.target }),
  },
  gitlab: { onAccountRemoved: async value => { assert.equal(value, account); calls.push('removed'); } },
  onRepositoryTransportChanged: async () => { throw new Error('test callback'); },
  onMutationStarting() { calls.push('starting'); return () => calls.push('settled'); },
  onMutationSucceeded: async ({ replayed }) => calls.push(['success', replayed]),
  mutationExecutor: {
    read: async () => previous,
    async execute({ record, perform }) {
      const replayed = Boolean(previous);
      previous ??= { ...record, result: await perform(), state: 'succeeded', createdAt: 1, updatedAt: 2 };
      return { replayed, record: previous };
    },
  },
};
const api = registerSourceControlRoutes(app, options);
assert(Object.isFrozen(api));
const shell = registerProviderRoutes(express.Router(), { providers });
app.use('/test', shell.extensionDispatcher);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, expected, body) => {
    const url = new URL(origin + '/api/source-control/' + path);
    url.searchParams.set('instance', instance);
    const response = await fetch(url, body && {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, `${path}: ${JSON.stringify(data)}`);
    if (path === 'binding?directory=a&directory=b' || path.includes('/auth/start')) assert.equal(response.headers.get('cache-control'), 'no-store');
    const { flowId, fetchedAt, ...stable } = data;
    output.push(stable);
    return data;
  };
  await events.removed(account);
  assert.deepEqual(calls, ['unavailable', 'removed']);
  await call('binding?directory=a&directory=b', 200);
  await call('repository-context', 409);
  await call('binding/transport', 500, { directory: context.directory });
  await call('instances', 200);
  await call('instances/aliases', 200, { provider, instance, aliases: ['https://alias.invalid', 'https://alias.invalid'] });
  await call('instances', 200);
  await call('instances/aliases', 409, { provider, instance, aliases: [instance] });
  await call('gitlab/capabilities?noDeviceGrant=1', 200);
  await call('gitlab/auth/token', 401, { token: 'test' });
  const { flowId } = await call('gitlab/auth/start', 200, {});
  for (const status of [200, 200, 410]) await call('gitlab/auth/complete', status, { flowId });
  await call('gitlab/pr/thread/start', 501, {});
  const statusPath = 'gitlab/pr/status?directory=/offline&branch=main';
  await call(statusPath, 200);
  await call(statusPath, 200);
  assert.equal(reads, 1);
  failure = Object.assign(new Error('upstream'), { status: 503 });
  await call(`${statusPath}&force=1`, 200);
  api.invalidateBranchStatus({ directory: context.directory, branch: 'main' });
  await call(statusPath, 503);
  failure = null;
  await call('gitlab/pulls/list?page=2x&query=abc&label=a&label=b&label=a&people=created&state=merged', 200);
  await call('gitlab/pulls/context?revision=bad', 400);
  await call(`gitlab/pulls/context?number=42&revision=${'A'.repeat(40)}`, 200);
  await call('gitlab/issues/get?number=1a', 400);
  const upload = `${origin}/api/source-control/gitlab/uploads/0123456789abcdef/`;
  for (const [file, status] of [['good.png', 206], ['bad.png', 415]]) {
    const response = await fetch(`${upload}${file}?owner=user&repo=test&instance=${instance}`, { headers: { range: 'bytes=0-2' } });
    assert.equal(response.status, status);
    assert(!response.headers.has('x-private'));
    output.push([response.status, response.headers.get('content-type'), response.headers.get('content-security-policy'),
      response.headers.get('content-range'), [...new Uint8Array(await response.arrayBuffer())]]);
  }
  assert(cancelled);
  const abort = new AbortController();
  const interrupted = fetch(`${upload}interrupt.png?owner=user&repo=test&instance=${instance}`, {
    headers: { range: 'bytes=0-2' }, signal: abort.signal,
  });
  const timeout = setTimeout(() => {
    const error = new Error('Client disconnect was not propagated to the upload');
    streaming.reject(error);
    disconnected.reject(error);
  }, 5000);
  try {
    await streaming.promise;
    abort.abort();
    await assert.rejects(interrupted, { name: 'AbortError' });
    await disconnected.promise;
  } finally { clearTimeout(timeout); }
  const target = { project: { owner: 'group', name: 'repo' } };
  await call('gitlab/pr/create', 200, { target });
  await call('gitlab/pr/create', 200, { target });
  await call('gitlab/pr/create', 409, { target: { ...target, number: 8 } });
  assert.equal(calls.filter(item => item === 'perform').length, 1);
  const patch = { context: { ...context, linked: true }, number: 1, revision: 'A'.repeat(40) };
  output.push(await api.readChangeRequestPatch(patch));
  failure = Object.assign(new Error('refused'), { status: 401, sourceControlIdentity: account });
  await assert.rejects(api.readChangeRequestPatch(patch), error => error === failure && error.statusCode === 401);
  shell.mountExtension({ ...entry, id: 'ext-test' });
  const ext = `${origin}/test/api/source-control/ext-test/auth/status?instance=${instance}`;
  assert.equal((await fetch(ext)).status, 200);
  shell.unmountExtension('ext-test');
  assert.equal((await fetch(ext)).status, 404);
  await call('ext-missing/auth/status', 404);
  console.log(JSON.stringify({ output, calls }));
} finally {
  server.closeAllConnections();
  server.close();
  await rm(configRoot, { recursive: true, force: true });
}
