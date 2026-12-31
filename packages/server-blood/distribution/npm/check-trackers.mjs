import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const secrets = ['pasted-secret', 'pasted-second', 'pasted-other', 'oauth-access', 'oauth-refresh', 'client-secret', 'sign-in-code'];
const modules = ['extension-accounts', 'extension-descriptor', 'extension-oauth', 'extension-sites', 'extension-tracker', 'extension-trackers', 'registry', 'route-error',
  'routes', 'session-origin', 'session-status-runtime', 'session-status'];
const provider = 'ext-board';
const people = { 'pasted-secret': ['u1', 'Mona'], 'pasted-second': ['u2', 'Ivo'], 'pasted-other': ['u9', 'Ada'] };
const item = (id, title = `Item ${id}`) => ({ id, identifier: id, title, url: `https://board.invalid/issue/${id}`,
  state: { id: 's1', name: 'Open', category: 'todo' }, labels: [{ id: 'l', name: 'bug', color: null }], assignee: { name: 'Mona', avatarUrl: null } });

function tracker(seen) {
  let refreshes = 0;
  const revoked = new Set();
  const answer = async (url, method, token, body) => {
    if (url.pathname === '/oauth/token') {
      const form = body.startsWith('{') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body));
      if (form.grant_type === 'refresh_token') {
        refreshes += 1;
        return refreshes > 1 ? [400, { error: 'invalid_grant' }] : [200, { access_token: 'oauth-access-2', expires_in: 40 }];
      }
      if (form.code !== 'sign-in-code') return [400, { error: 'invalid_grant', error_description: 'The code was refused' }];
      return [200, { access_token: 'oauth-access-1', refresh_token: 'oauth-refresh-1', expires_in: 30 }];
    }
    if (url.pathname === '/api/probe') return [200, { supported: true }];
    if (url.pathname === '/api/away') return [302, null, { location: 'http://127.0.0.1:1/api/me' }];
    const person = token.startsWith('oauth-access') ? ['u3', 'Olia'] : people[token];
    if (!person || revoked.has(token)) return [401, { code: 'EXPIRED' }];
    const [id, name] = person;
    const path = url.pathname.slice(5);
    if (path === 'me') return [200, { id, login: name.toLowerCase(), name, avatarUrl: 'https://board.invalid/a.png' }];
    if (path === 'items') {
      if (url.searchParams.get('query') === 'warn') return [200, { items: [item('W-1', 'warned')], cursor: null, hasMore: false }];
      if (url.searchParams.get('query') === 'busy') return [503, { code: 'BUSY' }];
      const second = url.searchParams.get('cursor') === 'page-2';
      return [200, { items: second ? [item('A-3')] : [item('A-1'), item('A-2')], cursor: second ? null : 'page-2', hasMore: !second }];
    }
    if (path === 'items/END-1') {
      revoked.add(token);
      return [401, { code: 'EXPIRED' }];
    }
    if (path === 'items/GONE-1') return [404, { code: 'GONE' }];
    if (path.startsWith('items/')) {
      const row = item(path.slice(6));
      if (method === 'POST') row.state.id = JSON.parse(body).stateId;
      return [200, { ...row, description: 'long', children: [item('A-9')], childrenMore: false, parent: item('A-0'), comments: [] }];
    }
    if (path === 'live') return [200, url.searchParams.get('ids').split(',').map(key => ({ identifier: key, title: key, state: { name: 'Open', category: 'todo' } }))];
    if (path === 'states') return [200, [{ id: 's1', name: 'Open', category: 'todo', position: 1 }]];
    if (path === 'containers') return [200, [{ id: 'c1', key: 'C', name: 'Core' }, { id: 'c2', key: null, name: 'Other' }]];
    if (path === 'filters') return [200, [{ id: 'f1', name: 'Mine' }]];
    return [200, { id: `comment-${seen.length}` }];
  };
  return createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const url = new URL(request.url, 'http://tracker.invalid');
    const { authorization = '' } = request.headers;
    seen.push([request.method, request.url, authorization, body]);
    const [status, value, headers] = await answer(url, request.method, authorization.replace('Bearer ', ''), body);
    response.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value));
  });
}
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

async function journey(server, consumer) {
  const home = await mkdtemp(join(tmpdir(), 'trackers-'));
  Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: home, OPENCHAMBER_DATA_DIR: home, NODE_ENV: 'production' });
  const load = name => import(pathToFileURL(join(server, `lib/${name}.js`)));
  const express = createRequire(join(consumer, 'package.json'))('express');
  const service = await load('guests/service');
  const { updateExtensionStore } = await load('guests/persist');
  const callback = await load('guests/host-callback');
  const { createOutboundHandles } = await load('source-control/outbound-handles');
  const { createTrackerAccounts, trackerAccountsPersistPath, trackerAccountsHealthPersistPath, trackerAccountsSnapshotPath, trackerAccountKey } = await load('trackers/extension-accounts');
  const { createTrackerOAuth } = await load('trackers/extension-oauth');
  const { createExtensionTrackers } = await load('trackers/extension-trackers');
  const { createTrackerRegistry } = await load('trackers/registry');
  const { createTrackerSessionStatus } = await load('trackers/session-status');
  const { registerTrackerRoutes } = await load('trackers/routes');

  const seen = [];
  const logs = [];
  const transcript = [];
  const boards = [tracker(seen), tracker(seen)];
  const [site, other] = (await Promise.all(boards.map(listen))).sort();
  let origin = '';
  const clean = text => text.replaceAll(home, 'HOME').replaceAll(encodeURIComponent(site), 'SITE').replaceAll(encodeURIComponent(other), 'OTHER').replaceAll(site, 'SITE').replaceAll(other, 'OTHER')
    .replaceAll(encodeURIComponent(origin), 'APP').replaceAll(origin, 'APP')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'UUID').replace(/(connectedAt|authorizedAt|checkedAt|expiresAt)(\\*":\s*)\d{13}/g, '$1$2TIME')
    .replace(/(state|code_challenge|code_verifier)=[\w-]{43}/g, '$1=RANDOM');
  for (const level of ['warn', 'error', 'log']) console[level] = (...args) => logs.push(clean(args.map(part => part?.stack ? part.message : String(part)).join(' ')));

  const packageRoot = join(home, 'board');
  await mkdir(packageRoot);
  await copyFile(fileURLToPath(new URL('./check-trackers-service.mjs', import.meta.url)), join(packageRoot, 'main.mjs'));
  const extensions = join(home, 'extensions.json');
  await updateExtensionStore(extensions, store => ({ ...store, paths: [packageRoot], capabilityGrants: { board: ['service'] } }));
  const guest = {
    id: 'board', name: 'Board', packageRoot, enabled: true, capabilities: ['service'], capabilityGrants: ['service'],
    service: { entry: 'main.mjs', runtime: 'host', provides: ['tracker'] },
    tracker: {
      wire: 1, label: 'Board', instances: { kind: 'user', label: 'Server', placeholder: 'https://board.example.com' },
      auth: { token: { header: 'authorization', scheme: 'bearer' }, oauth: { authorizeUrl: '/oauth/authorize', tokenUrl: '/oauth/token', scopes: ['read', 'write'] } },
      capabilities: { multipleAccounts: true, stateUpdate: true, children: true, labels: true, priority: true, fields: false, comments: true,
        filters: { people: true, priority: false, saved: true }, projectMapping: true, sessionComments: true },
      stateFilters: ['open', 'all'], identifier: 'key-number', urls: { item: ['/issue/{id}'] },
    },
  };
  let guests = [guest];
  const file = trackerAccountsPersistPath(home);
  const accounts = createTrackerAccounts({ persistPath: file });
  const handles = createOutboundHandles();
  const closeRoute = callback.setHostCallbackRoute('/tracker/outbound', { refusal: handles.refusal, serve: handles.serve });
  const registry = createTrackerRegistry();
  const sessionStatus = createTrackerSessionStatus({ registry });
  let changes = 0;
  const hosts = createExtensionTrackers({
    listGuests: async () => guests, currentGuest: async id => guests.find(row => row.id === id) ?? null, registry, accounts, handles,
    oauth: createTrackerOAuth(), sessionStatus, persistPath: extensions, emitChanged: () => { changes += 1; },
  });
  const app = express();
  registerTrackerRoutes(app, { registry, resolvePublicSessionOrigin: async () => 'https://chamber.example.com', getActiveTunnel: () => null });
  const web = createServer(app);
  origin = await listen(web);
  const note = (name, value) => transcript.push([name, clean(JSON.stringify(value) ?? 'undefined')]);
  const call = async (method, path, body, raw) => {
    const response = await fetch(`${origin}/api/tracker/${path}`, { method, redirect: 'manual',
      headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: raw ? body : JSON.stringify(body) });
    const text = await response.text();
    transcript.push([method, clean(path), response.status, response.headers.get('content-type'), clean(text)]);
    return { status: response.status, body: /json/.test(response.headers.get('content-type')) ? JSON.parse(text) : text };
  };
  const at = path => `${provider}/${path}`;
  const post = (path, body) => call('POST', at(path), body);
  const get = path => call('GET', at(path));
  const saved = async path => {
    note(path, { text: await readFile(path, 'utf8').catch(error => error.code), mode: await stat(path).then(row => row.mode & 0o777, () => null) });
  };
  try {
    for (const name of modules) {
      const exported = Object.entries(await load(`trackers/${name}`)).sort(([a], [b]) => a < b ? -1 : 1);
      note(name, exported.map(([key, value]) => [key, value instanceof Function ? value.length : String(value)]));
    }
    await hosts.reconcile();
    await call('GET', 'providers');
    await call('GET', 'nobody/items/list');
    await call('GET', 'linear/filters');
    await call('POST', 'linear/auth/token', { token: 'x' });
    await get('auth/status');
    await get('items/list');
    for (const query of ['state=odd', 'people=odd', 'priority=high', 'priority=odd', `instance=${'a'.repeat(2049)}`, `account=${'a'.repeat(2306)}`,
      `savedFilter=${'a'.repeat(1025)}`]) await get(`items/list?${query}`);
    for (const path of ['items/get', 'states', 'nowhere']) await get(path);
    await call('POST', at('auth/token'), '{', true).then(row => assert.equal(row.status, 400));
    transcript.pop();
    for (const body of [{}, { token: 'x'.repeat(4097) }, { token: 'x' }, { token: 'x', instance: 'http://board.invalid' }, { token: 'x', instance: `${site}/path` },
      { token: 'wrong', instance: site }, { token: 'x', accountId: 'a' }, [], null]) await post('auth/token', body);
    await post('auth/activate', {});
    await post('auth/cancel', {});
    for (const [token, instance] of [['pasted-secret', site], ['pasted-second', undefined], ['pasted-other', other]]) {
      assert.equal((await post('auth/token', { token, instance })).status, 200);
      await hosts.reconcile();
    }
    await saved(file);
    const status = await get('auth/status');
    const [first, second, third] = status.body.accounts.map(row => row.id);
    assert.equal((await get('items/list')).body.items.length, 2);
    await post('auth/activate', { accountId: 'nobody' });
    assert.equal((await post('auth/activate', { accountId: first })).status, 200);
    await post('auth/token', { token: 'pasted-second', instance: site, accountId: first });
    await call('GET', 'providers?patterns=full');
    const page = await get('items/list?state=all&people=me&containerId=c1&savedFilter=f1&query=words');
    await get(`items/list?state=all&cursor=${page.body.cursor}`);
    await get(`items/list?account=${encodeURIComponent(second)}`);
    await get(`items/list?account=${encodeURIComponent(first)}`);
    for (const query of ['a-1', `${site}/issue/a-1`, `${other}/issue/A-7`, 'https://unknown.invalid/issue/A-1']) await get(`items/list?query=${encodeURIComponent(query)}`);
    for (const path of ['items/get?id=A-1', `items/get?id=A-1&instance=${encodeURIComponent(other)}`, 'items/get?id=A-1&instance=https://nobody.invalid',
      `items/get?id=${encodeURIComponent(`${other}/issue/A-7`)}`, 'states?containerId=c1', 'filters', 'items/list?query=busy']) await get(path);
    await post('items/update', { id: 'A-1', stateId: 's2' });
    await post('items/update', { id: 'A-1' });
    await post('comments', { identifier: 'a-1', body: 'Hello' });
    for (const body of [{ identifier: 'a-1', body: ' ' }, { identifier: 'not one', body: 'x' }, { identifier: 'A-1', body: 'x', account: second }]) await post('comments', body);
    const implementation = await registry.implementation(provider);
    note('live', await implementation.liveSummaries(Array.from({ length: 51 }, (_, index) => `A-${index}`)));
    note('match', [`${site}/issue/a-5`, `${site}/other/a-5`, 'nothing'].map(url => implementation.matchUrl(url)));
    const escaped = await get('items/get?id=ESC-1');
    const attempts = JSON.parse(escaped.body.item.description);
    assert(attempts.slice(0, 6).every(row => row.refused >= 400 && row.refused < 500), escaped.body.item.description);
    assert(attempts.slice(-2).every(row => row.code === 'HANDLE_UNKNOWN'), escaped.body.item.description);
    for (const id of ['LIE-1', 'BAD-1', 'GONE-1', 'DIE-1', 'A-1']) await get(`items/get?id=${id}`);
    assert.equal((await get('auth/status')).body.account.status, 'valid');
    await get('items/list?query=warn');
    await saved(trackerAccountsHealthPersistPath(home));
    assert.equal((await get('auth/status')).body.account.health.state, 'needs-attention');
    await get('items/list');
    await saved(trackerAccountsHealthPersistPath(home));
    await get('items/get?id=END-1');
    assert.equal((await get('auth/status')).body.accounts.find(row => row.id === first).status, 'invalid');
    await saved(file);
    await get('mapping');
    for (const body of [{ defaultProjectPath: '/work', containerProjectPaths: { c1: '/work/core', c2: ' ' } }, { containerProjectPaths: [] }, [],
      { containerProjectPaths: { c1: 'a'.repeat(4097) } }]) await call('PUT', at('mapping'), body);
    await get('preferences');
    await post('session-status', { kind: 'started', sessionId: 'ses_1', identifier: 'A-1' });
    await call('PUT', at('preferences'), { sessionComments: 'yes' });
    await call('PUT', at('preferences'), { sessionComments: true });
    for (const body of [{}, { kind: 'started' }, { kind: 'started', sessionId: 'ses_1' }, { kind: 'started', sessionId: 'ses_1', identifier: '?' },
      { kind: 'completed', sessionId: 'ses_1' }]) await post('session-status', body);
    const twice = { kind: 'started', sessionId: 'ses_1', identifier: 'a-1', sessionOrigin: 'http://127.0.0.1:3000' };
    const [one, two] = await Promise.all([implementation.sessionStatus.post({ ...twice, sessionOrigin: 'https://chamber.example.com' }),
      implementation.sessionStatus.post({ ...twice, sessionOrigin: 'https://chamber.example.com' })]);
    assert.deepEqual(one, two);
    note('started', one);
    await post('session-status', twice);
    await post('session-status', { ...twice, sessionId: 'ses_2' });
    const events = [{ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } }, { type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'idle' } } },
      { type: 'session.error', properties: { sessionID: 'ses_2', error: { name: 'MessageAbortedError' } } }, { type: 'session.error', properties: { sessionID: 'ses_2', error: { name: 'Other' } } },
      { type: 'session.status', properties: { sessionID: 'ses_9', status: { type: 'idle' } } }];
    for (const event of events) {
      sessionStatus.processPayload(event, { spaceId: 'space' });
      sessionStatus.processPayload(event);
      await delay(300);
    }
    const comments = seen.filter(([method, path]) => method === 'POST' && path === '/api/comments').map(row => JSON.parse(row[3]).body);
    assert.equal(comments.filter(body => body.includes('OpenChamber session')).length, 4, comments.join('\n'));
    await saved(file);
    await post('auth/start', { instance: site });
    for (const body of [{ clientId: ' ' }, { clientId: 'client', clientSecret: 'client-secret', instance: 'https://nobody.invalid' },
      { clientId: 'client', clientSecret: 'client-secret', instance: site }, { clientId: 'client', instance: site }]) await call('PUT', at('auth/oauth-client'), body);
    const start = async body => {
      const { body: { authorizationUrl, attempt } } = await post('auth/start', body);
      return { attempt, state: new URL(authorizationUrl).searchParams.get('state') };
    };
    const back = async (id, query) => {
      const response = await fetch(`${origin}/api/tracker/${id}/oauth/callback?${new URLSearchParams(query)}`);
      transcript.push(['callback', id, response.status, response.headers.get('content-type'), clean(await response.text())]);
      return response.status;
    };
    let signIn = await start({ instance: site });
    assert.equal(await back(provider, { code: 'sign-in-code', state: 'made-up' }), 400);
    await back('linear', { code: 'sign-in-code', state: signIn.state });
    await back('nobody', { code: 'sign-in-code', state: signIn.state });
    assert.equal(await back(provider, { state: signIn.state, error: 'access_denied', error_description: '<b>No</b>' }), 400);
    assert.equal(await back(provider, { code: 'sign-in-code', state: signIn.state }), 400);
    signIn = await start({ instance: site });
    assert.equal(await back(provider, { code: 'bad', state: signIn.state }), 400);
    signIn = await start({ instance: site });
    await post('auth/cancel', { attempt: 'other' });
    await post('auth/cancel', { attempt: signIn.attempt });
    assert.equal(await back(provider, { code: 'sign-in-code', state: signIn.state }), 400);
    signIn = await start({ instance: site, accountId: second });
    assert.equal(await back(provider, { code: 'sign-in-code', state: signIn.state }), 400);
    const replaced = await start({ instance: site });
    signIn = await start({ instance: site });
    assert.equal(await back(provider, { code: 'sign-in-code', state: replaced.state }), 400);
    assert.equal(await back(provider, { code: 'sign-in-code', state: signIn.state }), 200);
    assert.equal(await back(provider, { code: 'sign-in-code', state: signIn.state }), 400);
    await hosts.reconcile();
    await saved(file);
    await get('items/list');
    await get('items/list');
    await saved(file);
    const slow = Date.now();
    assert.equal((await get('items/get?id=SLOW-1')).status, 503);
    assert(Date.now() - slow > 5000);
    const kept = await readFile(file, 'utf8');
    await writeFile(file, '{ broken');
    await get('auth/status');
    await saved(file);
    await writeFile(file, kept);
    await writeFile(trackerAccountsHealthPersistPath(home), '[]');
    await post('auth/activate', { accountId: third });
    assert.equal(await readFile(file, 'utf8'), kept);
    await rm(trackerAccountsHealthPersistPath(home));
    const locked = join(home, 'locked');
    await mkdir(locked);
    await writeFile(join(locked, 'tracker-accounts.json'), kept, { mode: 0o600 });
    await chmod(locked, 0o500);
    if (process.getuid() !== 0) await assert.rejects(createTrackerAccounts({ persistPath: join(locked, 'tracker-accounts.json') }).setPreferences(provider, { sessionComments: false }));
    assert.equal(await readFile(join(locked, 'tracker-accounts.json'), 'utf8'), kept);
    await chmod(locked, 0o700);
    const crowd = createTrackerAccounts({ persistPath: join(home, 'crowd/tracker-accounts.json') });
    const credential = { kind: 'token', token: 'pasted-secret', login: null };
    const joins = await Promise.allSettled(Array.from({ length: 34 }, (_, index) => crowd.connect('ext-crowd', { instance: site, account: { providerId: `u${index}`, login: null }, credential })));
    note('crowd', joins.map(row => row.reason?.code ?? row.value.accounts.length));
    await Promise.all([crowd.setMapping('ext-crowd', { defaultProjectPath: null, containerProjectPaths: { a: '/a' } }), crowd.setPreferences('ext-crowd', { sessionComments: true }),
      crowd.markInvalid('ext-crowd', trackerAccountKey(site, 'u31'), 'unauthorized'), crowd.removeAccount('ext-crowd', trackerAccountKey(site, 'u3'))]);
    await saved(join(home, 'crowd/tracker-accounts.json'));
    const old = join(home, 'old/tracker-accounts.json');
    await mkdir(join(home, 'old'));
    const legacy = { id: 'u1', login: 'mona', revision: '11111111-1111-4111-8111-111111111111', connectedAt: 1, status: 'valid', credential };
    await writeFile(old, JSON.stringify({ version: 1, trackers: { 'ext-a': { instance: site, accounts: [legacy], activeAccountId: 'u1',
      client: { id: 'client', secret: 'client-secret', target: { authorizeUrl: `${site}/a`, tokenUrl: `${site}/t` } }, preferences: { sessionComments: true } },
    'ext-b': { instance: other, accounts: [], activeAccountId: null } } }));
    const upgraded = createTrackerAccounts({ persistPath: old });
    note('list', await upgraded.list());
    note('pin', [await upgraded.pinServer('ext-b', site), await upgraded.pinServer('ext-b', site), await upgraded.pinServer('ext-a', other)]);
    await saved(old);
    await saved(trackerAccountsSnapshotPath(old));
    note('removed', [await upgraded.remove('ext-a'), await upgraded.remove('ext-a')]);
    await saved(old);
    await saved(trackerAccountsSnapshotPath(old));
    await call('DELETE', at('auth'));
    await get('auth/status');
    guests = [{ ...guest, enabled: false }];
    await hosts.deactivated({ guestId: 'board' });
    await get('items/list');
    await hosts.deactivated({ guestId: 'board', removed: true });
    await saved(file);
    note('changes', changes > 0);
    note('files', (await Promise.all(['.', 'crowd', 'old', 'locked'].map(path => readdir(join(home, path))))).flat().filter(name => name.includes('.tmp')));
    note('requests', seen);
    const visible = JSON.stringify([transcript.filter(([name]) => !name.startsWith('/') && name !== 'requests'), logs]);
    for (const secret of secrets) assert(!visible.includes(secret), `${secret} left the server: ${visible.slice(visible.indexOf(secret) - 200, visible.indexOf(secret) + 40)}`);
    return { transcript: transcript.map(([name, ...row]) => [clean(name), ...row]), logs };
  } finally {
    closeRoute();
    await service.stopAllGuestServices();
    await callback.stopHostCallbackListener();
    for (const running of [web, ...boards]) {
      running.closeAllConnections();
      running.close();
    }
    await rm(home, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--journey') {
  const result = await journey(resolve(process.argv[3]), resolve(process.argv[4]));
  process.stdout.write(JSON.stringify(result), () => process.exit(0));
} else {
  const [server, reference, consumer] = process.argv.slice(2);
  const run = async root => {
    const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), '--journey', root, consumer], { maxBuffer: 64 * 1024 * 1024 });
    return JSON.parse(stdout);
  };
  const [actual, expected] = await Promise.all([run(server), run(reference)]);
  for (let index = 0; index < expected.transcript.length; index += 1) assert.deepEqual(actual.transcript[index], expected.transcript[index], `step ${index}`);
  assert.deepEqual(actual, expected);
  console.log(`trackers: ${expected.transcript.length} steps and ${expected.logs.length} log lines match`);
}
