import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const home = mkdtempSync(join(tmpdir(), 'github-provider-'));
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: home, OPENCHAMBER_DATA_DIR: home, GH_CONFIG_DIR: home, PATH: '' });
for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_HOST', 'GITHUB_ENTERPRISE_TOKEN', 'GH_ENTERPRISE_TOKEN']) delete process.env[key];
try {
  const path = resolve(process.argv[2], 'build/server/lib/github/provider.js');
  const { createProvider } = await import(pathToFileURL(path));
  const events = [];
  const calls = [];
  const host = 'forge.invalid';
  const client = { openChamberHost: host, rest: { issues: { listLabelsForRepo: async args => { calls.push(args); return { data: [{ name: 'ok' }] }; } } } };
  const repo = { owner: 'o', repo: 'r', host, source: 'origin' };
  const user = { login: 'test' };
  const account = { credentialId: 'local', status: 'valid', credentialRevision: 4, providerUserId: `${host}#1`, source: 'pat', user };
  const invalidated = async identity => { events.push(identity); };
  let notify;
  const patch = async (input, opts) => { assert.equal(opts.onAccountUnavailable, invalidated); return input; };
  const summaries = { fetchPrSummaries: async ({ octokit, ...args }) => { assert.equal(octokit, client); calls.push(args); return args; }, isGraphqlRateLimitError: () => false };
  const modules = {
    octokit: { getOctokitForAccountId: async (id, opts) => { notify = opts.onUnauthorized; return id === 'local' ? { ...account, octokit: client } : null; },
      getOctokitOrNull: async name => { calls.push(name); return client; },
      getGitHubCliCredential: async (id, revision) => { calls.push([id, revision]); return account; } },
    summaries, rateLimit: { isGitHubRateLimited: () => false, isGitHubRateLimitError: e => e.status === 429,
      noteGitHubRateLimit: (error, name) => calls.push([error.status, name]) },
    repo: { resolveGitHubRepoFromDirectory: async (...args) => { calls.push(args); return { repo }; } },
    forks: { resolveRepoNetwork: async (api, ...args) => { assert.equal(api, client); calls.push(args); return [repo]; } },
    prStatus: { invalidateRepoPullsCache: (owner, name, api) => { assert.equal(api, client); calls.push([owner, name]); } },
    patch: { readGitHubChangeRequestPatch: patch, readGitHubChangeRequestFile: patch },
  };
  const descriptor = { id: 'custom' };
  const provider = createProvider({ descriptor, modules: async () => modules, events: { invalidated }, authStore: { github: {
    listInstances: async () => ['github.com', host], readInstance: async instance => instance === host ? { accounts: [account, { ...account, status: 'invalid' }] } : null,
  } } });
  assert.equal(provider.descriptor, descriptor);
  for (const value of [provider, provider.auth, provider.resources, provider.transport, provider.mutations]) assert(Object.isFrozen(value));
  assert.equal(provider.classifyFailure({ name: 'TimeoutError', status: 401 }), 'temporarily-unavailable');
  assert.equal(provider.classifyFailure({ response: { status: 401 } }), 'invalid-token');
  assert.equal(provider.classifyFailure({ status: 403 }), 'provider-error');
  const { auth, resources, transport, mutations } = provider;
  const instances = await auth.listInstances();
  assert.equal(auth.ownsHost({ host: host.toUpperCase(), knownInstances: instances }), host);
  assert.equal(auth.ownsHost({ host: 'unknown', knownInstances: instances }), null);
  const connected = await auth.listConnectedAccounts();
  assert.equal(connected.length, 1);
  assert.equal(connected[0].user, user);
  const session = await auth.resolveAccount({ instance: ' FORGE.invalid ', accountId: 'local' });
  assert(Object.isFrozen(session));
  assert.equal(session.instance, host);
  await notify(session, true);
  await notify(session, false);
  assert.deepEqual(events, [session]);
  await assert.rejects(auth.resolveAccount({ instance: 'other', accountId: 'local' }), error => error.sourceControlAccountUnavailable && error.sourceControlIdentity.instance === 'other');
  const current = await auth.resolveAccount({ instance: '', accountId: 'missing', orCurrent: true });
  assert.equal(current.persisted, false);
  assert.equal(await auth.invalidateAccount({ ...session, persisted: false }), false);
  assert.equal(events.at(-1).provider, 'custom');
  assert.equal(await auth.readCurrentAccountId({ instance: ' GitHub.com. ' }), null);
  assert.equal(await transport.readCredential({ instance: 'other', credentialId: `${host}#cli:1` }), null);
  assert.equal((await transport.readCredential({ instance: host, credentialId: `${host}#cli:1`, credentialRevision: 4 })).user, user);
  const opts = { session, directory: '/test', remote: 'origin', context: {}, project: { owner: 'o', name: 'r' } };
  assert.deepEqual(await resources.listLabels(opts), [{ name: 'ok' }]);
  await assert.rejects(resources.listLabels({ ...opts, session: { ...session } }), { status: 401, sourceControlAccountUnavailable: true });
  await assert.rejects(resources.readUpload({ ...opts, project: { owner: 'foreign', name: 'repo' } }), { status: 404 });
  assert.equal(await resources.readChangeRequestPatch(opts), opts);
  assert.equal(await resources.readChangeRequestFile(opts), opts);
  await resources.liveSummaries({ session });
  assert.deepEqual(await resources.liveSummaries({ session: { ...session } }), { status: 'disconnected' });
  summaries.fetchPrSummaries = () => { throw { status: 429 }; };
  assert.deepEqual(await resources.liveSummaries({ session }), { status: 'unavailable' });
  await mutations.afterSuccess({ session, target: { project: opts.project } });
  const standard = createProvider({});
  assert.equal(standard.descriptor.id, 'github');
  assert.deepEqual(await standard.resources.liveSummaries({ session }), { status: 'disconnected' });
  console.log(JSON.stringify({ instances, connected, session, current, events, calls, auth: Object.keys(auth), resources: Object.keys(resources), mutations: Object.keys(mutations) }));
} finally { rmSync(home, { force: true, recursive: true }); }
