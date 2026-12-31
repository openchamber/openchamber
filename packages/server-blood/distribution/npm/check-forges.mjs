import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = resolve(process.argv[2]);
async function load(path) {
  const file = resolve(root, 'lib', `${path}.js`);
  const module = await import(pathToFileURL(file));
  const required = createRequire(import.meta.url)(file);
  for (const key of Object.keys(module)) assert.equal(required[key], module[key]);
  return module;
}
const result = {};
for (const name of ['gitea', 'gerrit']) {
  const gerrit = name === 'gerrit';
  const family = gerrit ? 'Gerrit' : 'Gitea';
  const fixtures = await load(`${name}/fixtures/fake-fetch`);
  const verify = await load(`${name}/verify`);
  const api = await load(`${name}/client`);
  const create = api[`create${family}Client`];
  const ErrorType = api[`${family}RequestError`];
  const classify = api[`classify${family}Failure`];
  const routes = gerrit ? fixtures.changeRoutes : fixtures.forkNetworkRoutes;
  const pause = [];
  let attempts = 0;
  let seen;
  const forwarded = new Error('injected');
  const { fetch, calls } = fixtures[`fake${family}`](routes({
    'GET /retry': () => ++attempts < 3 ? new Response(null, { status: 502 }) : [{ _more_changes: true }],
    'GET /redirect': () => Response.redirect('https://invalid.example/'),
    'GET /refused': () => new Response('denied', { status: 401 }),
    'POST /comment': async call => { seen = call; return call.body; },
    'POST /failed': () => { throw forwarded; },
    'GET /raw': () => gerrit ? fixtures.gerritBase64('YQ==') : new Response('a'),
    'GET /forgejo/version': { version: 'v13.0+gitea-1.22' },
  }));
  const opts = { origin: fixtures.ORIGIN, login: 'test', password: 'offline', token: 'offline', fetch,
    delay: async ms => { pause.push(ms); } };
  const client = create(opts);
  assert(Object.isFrozen(client));
  const page = await client.page('/retry', { q: ['open', 'label'], omitted: '', active: false }, { limit: 1 });
  assert.deepEqual(pause, [500, 1000]);
  assert.equal(page.hasMore, true);
  assert.deepEqual(await client.post('/comment', { id: 2 }), { id: 2 });
  assert.equal(seen, calls.at(-1));
  await assert.rejects(client.post('/failed'), error => error === forwarded);
  for (const [path, status] of [['/redirect', 302], ['/refused', 401], ['https://invalid.example/', undefined]]) {
    await assert.rejects(client.get(path), error => error instanceof ErrorType && error.status === status &&
      classify(error) === (status === 401 ? 'invalid-token' : 'provider-error'));
  }
  assert.equal(classify({ cause: { code: 'ECONNRESET' } }), 'unreachable');
  const bytes = await (gerrit ? client.base64('/raw') : client.bytes('/raw'));
  assert(Buffer.isBuffer(bytes));
  assert.equal(bytes.toString(), 'a');
  const user = await (gerrit ? verify.verifyGerritCredentials(opts) : verify.verifyGiteaToken(opts));
  const version = await verify[`probe${family}Version`](opts);
  result[name] = { page, version, user, calls: calls.map(c => [c.method, c.url.pathname, c.url.search, c.redirect, c.authenticated]) };
}
const network = await load('gitlab/network');
const { verifyGitLabToken } = await load('gitlab/verify');
const opts = { origin: 'https://gitlab.example', token: 'fixture' };
for (const status of [401, 403, 429, 500, 404]) {
  await assert.rejects(verifyGitLabToken({ ...opts, fetch: async () => new Response(null, { status }) }), error => {
    assert(error instanceof network.GitLabRequestError);
    result[status] = [network.classifyGitLabFailure(error), error.status, error.message];
    return true;
  });
}
result.gitlab = await verifyGitLabToken({ ...opts, fetch: async (url, init) => {
  assert.equal(init.redirect, 'error');
  assert(init.signal instanceof AbortSignal);
  return Response.json({ id: 4, username: 'name', name: 'Test' });
} });
console.log(JSON.stringify(result));
