import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
const routes = await load('routes');
const index = await load('index');
assert.equal(index.createWorktreeInstanceDisposer, routes.createWorktreeInstanceDisposer);
const trace = [];
const calls = [];
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  calls.push([req.method, req.url, req.headers['x-fixture'], body]);
  res.setHeader('content-type', 'application/json');
  if (req.method === 'GET') res.end(JSON.stringify([{ directory: '/test/child' }, { directory: '/testing' }]));
  else res.writeHead(204).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  await routes.createWorktreeInstanceDisposer({
    buildOpenCodeUrl(...args) { trace.push(args); return `http://127.0.0.1:${server.address().port}/`; },
    getOpenCodeAuthHeaders: () => ({ 'x-fixture': 'test' }),
  })('/test');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call[2] === 'test'));
  trace.push(calls.sort());
} finally { server.close(); }
const handlers = new Map();
const app = Object.fromEntries(['get', 'put', 'post', 'delete'].map(method => [method, (path, handler) => {
  const key = `${method} ${path}`;
  assert.ok(!handlers.has(key));
  handlers.set(key, handler);
}]));
const endpoint = { fingerprint: 'fp', displayUrl: 'https://example.invalid/repo' };
const remote = { name: 'origin', fetch: endpoint, push: endpoint, mode: 'managed', credentialId: 'private', readiness: 'ready' };
const provider = { provider: 'gitea', primaryRemote: 'origin', readiness: 'ready', endpoint, repository: { owner: 'Example' } };
const api = routes.registerGitRoutes(app, {
  networkOperations: {
    plan(input) {
      if (input.fail) throw Object.assign(new Error(`Bad ${input.directory}`), { code: input.fail });
      return input;
    },
    get: id => ({ id }), execute: id => ({ id, state: 'running' }), cancel: id => ({ id, state: 'cancelled' }),
  },
  managedSshInventory: { inventory: () => [], discover: input => Object.keys(input) },
  contributorProvenance: { read: async () => ({ provenance: { kind: 'contributor-fork', provider: 'different' }, revision: 3, repositoryId: 'repo' }) },
  getSourceControlBinding: async () => ({
    repository: { repositoryId: 'repo', configRevision: 'cfg', remotes: [remote] }, revision: 2,
    binding: { repositoryId: 'repo', revision: 2, remotes: [remote], providers: [provider] },
  }),
  resolveSourceControlAccount: async () => ({ user: { login: 'example' } }),
});
assert.equal(api.createWorktreeInstanceDisposer, routes.createWorktreeInstanceDisposer);
assert.ok(handlers.size > 80);
trace.push([...handlers.keys()]);
const call = async (method, name, status, body, query = {}, id = 'op') => {
  const res = {
    code: 200, headers: {},
    set(key, value) { this.headers[key] = value; return this; },
    status(code) { this.code = code; return this; },
    json(payload) { this.payload = payload; return this; },
  };
  await handlers.get(`${method} /api/git/${name}`)({ body, query, params: { id } }, res);
  assert.equal(res.code, status, `${name}: ${JSON.stringify(res.payload)}`);
  assert.notEqual(res.payload, undefined);
  trace.push([name, res.code, res.payload, res.headers]);
  return res.payload;
};
await call('post', 'network-operations', 201, { operation: 'fetch' });
for (const [fail, status] of [['INVALID_REQUEST', 400], ['GIT_NETWORK_OPERATION_STORAGE_INVALID', 500],
  ['GIT_NETWORK_OPERATION_AUTHORITY_CHANGED', 409], ['GIT_NETWORK_OPERATION_NOT_FOUND', 404], ['AUTHENTICATION_REQUIRED', 401]]) {
  const result = await call('post', 'network-operations', status, { fail, directory: '/secret' });
  assert.ok(!result.error.includes('/secret'));
}
await call('post', 'network-operations/:id/execute', 400, { extra: true });
await call('post', 'network-operations/:id/execute', 200, {});
await call('get', 'network-operations/:id', 400, undefined, {}, '../bad');
await call('post', 'network-operations/:id/cancel', 200);
await call('post', 'managed-ssh-credentials', 400, { operation: 'inventory', passphrase: '' });
await call('post', 'managed-ssh-credentials', 200, { operation: 'discover', passphrase: 'fixture' });
const query = { directory: '/example' };
const selection = await call('get', 'contributor-destinations', 200, undefined, query);
assert.equal(selection.candidates[0].classification, 'own-fork');
assert.ok(!JSON.stringify(selection).includes('private'));
await call('post', 'push', 409, {}, query);
await call('post', 'worktrees/checkout-trust', 400, { decision: 'skip' }, query);
await call('post', 'projects', 400, { directories: [] });
await call('post', 'worktrees/archives', 501, { directory: '/child' }, query);
await call('put', 'worktrees/pin', 400, { pinned: 'false' }, query);
await call('post', 'reset-to-commit', 400, { hash: 'main' }, query);
const directory = await mkdtemp(join(tmpdir(), 'git-routes-'));
const git = (...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' });
try {
  await call('get', 'check', 200, undefined, { directory });
  git('init', '-q', '-b', 'main');
  await writeFile(join(directory, 'note'), 'new\n');
  await call('post', 'stage', 200, { path: 'note' }, { directory });
  assert.equal(git('diff', '--cached', '--name-only'), 'note\n');
  await call('get', 'diff', 200, undefined, { directory, path: 'note', staged: 'true' });
  await call('post', 'unstage', 200, { paths: ['note'] }, { directory });
  assert.equal(git('diff', '--cached', '--name-only'), '');
} finally { await rm(directory, { recursive: true, force: true }); }
console.log(createHash('sha256').update(JSON.stringify(trace)).digest('hex'));
