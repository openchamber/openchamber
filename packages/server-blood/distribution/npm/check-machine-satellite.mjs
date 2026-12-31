import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const installed = name => require.resolve(`@openchamber/web/server/lib/${name}.js`);
const load = path => import(pathToFileURL(path));
const project = (name, prefix) => ({ identity: `forge.test/team/${name}`, cloneUrl: `https://forge.test/team/${name}.git`, ...(prefix && { prefix }) });

async function exercise(file) {
  const satellite = await load(file('node-self/satellite'));
  const hub = await load(file('nodes/satellites'));
  const { registerSatelliteRoutes } = await load(file('node-self/satellite-routes'));
  const { RESOLVED_WORKTREE_START_COMMIT } = await load(file('git/service-contracts'));
  const root = await mkdtemp(join(tmpdir(), 'oc-satellite-'));
  const trace = [];
  const plain = value => JSON.parse(JSON.stringify(value).replaceAll(root, '/root'));
  const log = (...row) => trace.push(plain(row));
  let clock = Date.UTC(2030, 0, 1), blocked = false, release;
  const start = { commit: 'a'.repeat(40), ref: 'refs/remotes/origin/main' };
  const git = {
    async clone(url, directory, signal) {
      log('clone', url, directory);
      if (url.includes('private')) return { ok: false, message: 'one\ntwo\nthree\nfatal: Authentication failed' };
      if (url.includes('slow')) {
        await new Promise(done => { release = done; });
        log('aborted', signal.aborted);
      }
      await mkdir(join(directory, 'app'), { recursive: true });
      return { ok: true };
    },
    fetch: async (directory, identity) => { log('fetch', directory, identity); return { ok: true, prefix: '', start }; },
    localStart: async (_, identity, ref) => ref === 'gone' ? null : { commit: start.commit, ref: ref ?? 'HEAD' },
    identityOf: async directory => directory.endsWith('adopted') ? 'forge.test/team/adopted' : null,
    topLevel: async directory => directory.replace(/\/app$/, ''),
  };
  const timers = new Set();
  const store = join(root, 'state/satellites.json');
  const create = () => satellite.createSatellites({
    git, storeFile: store, projectsRoot: async () => root, knownProjects: async () => [], now: () => clock, isBlocked: () => blocked,
    registerProject: async (directory, label) => log('register', directory, label), logger: { warn: message => log('warn', message) },
    setTimer: (run, ms) => { const timer = { run, ms }; timers.add(timer); return timer; }, clearTimer: timer => timers.delete(timer),
  });
  const until = async (test) => { for (let i = 0; !test(); i++) { assert(i < 400, 'timed out'); await new Promise(done => { setTimeout(done, 5); }); } };
  const app = express();
  let machine = create();
  let server;
  try {
    await mkdir(join(root, 'adopted'));
    await mkdir(join(root, 'plain'));
    await machine.start();
    const settled = () => machine.status().every(item => item.state !== 'cloning');
    await machine.apply('one', [project('plain', 'app'), project('adopted'), project('private')]);
    await until(settled);
    log(machine.status());
    assert.deepEqual(machine.status().map(item => item.state), ['ready', 'ready', 'needs_sign_in']);
    assert.equal([...timers].every(timer => timer.ms === satellite.SATELLITE_FETCH_INTERVAL_MS), true);
    await machine.settled();
    if (process.platform !== 'win32') assert.equal((await stat(store)).mode & 0o777, 0o600);
    log(JSON.parse(await readFile(store, 'utf8')));
    const directory = join(root, 'adopted');
    log(await machine.startSessionIn(directory), await machine.startSessionIn(directory, 'topic'), await machine.startSessionIn(root));
    const chosen = await satellite.satelliteWorktreeInput(directory, null, { satellites: machine, now: () => 36 });
    assert.equal(chosen[RESOLVED_WORKTREE_START_COMMIT], start.commit);
    log(chosen);
    await assert.rejects(satellite.satelliteWorktreeInput(directory, { mode: 'new', name: 'x', startRef: 'gone' }, { satellites: machine }), { statusCode: 409 });
    clock += 30_000;
    const before = trace.length;
    await machine.startSessionIn(directory);
    await until(() => trace.length > before && settled());
    await machine.apply('one', [project('plain', 'app'), project('adopted')]);
    await machine.apply('two', [project('slow')]);
    await until(() => release);
    await machine.apply('two', []);
    release();
    await until(() => trace.some(([name, value]) => name === 'aborted' && value));
    await until(settled);
    machine.close();
    assert.equal(timers.size, 0);
    machine = create();
    await machine.start();
    await until(settled);
    log(machine.status());

    registerSatelliteRoutes(app, {
      satellites: machine, hubOf: async req => req.headers.hub ? { hub: 'one', hubLabel: 'Hub' } : null, isFilesBlocked: () => blocked,
      filesBlockedMessage: 'files blocked', isIgnored: async () => true, isProjectRoot: async () => false, git: async () => ({ success: true, stdout: '' }),
      startSessionWorktree: async path => path === '/fail' ? Promise.reject(new Error('')) : path === '/repo' ? '/work tree' : null,
      getRelayIdentity: async () => { throw new Error('no identity'); },
    });
    app.post('/api/session', (req, res) => res.json({ url: req.url, body: req.body, directory: req.headers['x-opencode-directory'] ?? null }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const call = async (method, path, body, headers = { hub: '1' }) => {
      const answer = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
      });
      log(method, path, answer.status, await answer.json());
      return answer.status;
    };
    const base = '/api/openchamber/node';
    assert.equal(await call('PUT', `${base}/satellite/projects`, { projects: [] }, {}), 403);
    assert.equal(await call('PUT', `${base}/satellite/projects`, { projects: [{ ...project('plain'), cloneUrl: 'https://forge.test/x/y.git' }] }), 400);
    assert.equal(await call('PUT', `${base}/satellite/projects`, { projects: [project('adopted')] }), 200);
    for (const target of [`/nodes/abcdef123456/x`, '/elsewhere']) await call('POST', `${base}/projects/files`, { directory: target, files: [] });
    assert.equal(await call('POST', `${base}/projects/files/sealed-copy`, { sealed: '' }), 400);
    assert.equal(await call('POST', `${base}/projects/files/sealed-copy`, { sealed: 'x' }), 500);
    await call('POST', '/api/session', { location: { directory: '/repo', kept: 1 }, title: 'T' });
    await call('POST', '/api/session?directory=%2Frepo', {});
    await call('POST', '/api/session', {}, { 'x-opencode-directory': '%2Frepo', 'x-opencode-directory-encoding': 'uri' });
    await call('POST', '/api/session', {}, { 'x-opencode-directory': '%', 'x-opencode-directory-encoding': 'uri' });
    assert.equal(await call('POST', '/api/session', { location: { directory: '/fail' } }), 500);
    blocked = true;
    assert.equal(await call('PUT', `${base}/satellite/projects`, { projects: [] }), 403);
    assert.equal(await call('POST', `${base}/projects/files`, {}), 403);
    machine.policyChanged();
    assert.deepEqual(machine.status(), []);

    blocked = false;
    let node = { id: 'machine', satellite: [{ broken: true }] };
    let prefix = '', kept = [], ignored = true, fail = false;
    const { identity, cloneUrl } = project('plain');
    const status = () => [{ identity, directory: '/remote/plain', state: 'ready', fetchedAt: null, prefix }];
    const bindings = hub.createSatelliteBindings({
      known: async () => [node], update: async (id, change) => id === node.id ? node = change(node) : null, reported: status,
      prepareMachineFileSeal: async () => async (payload, purpose) => { log('seal', purpose, payload); return { sealed: 'x' }; },
      async callJson(id, request) {
        log('call', id, request.method, request.path, request.body, request.timeoutMs);
        if (fail) throw new hub.SatelliteError('down', 'down', 503);
        if (request.method === 'PUT') return { satellite: status() };
        return { written: ['app/.env'].filter(path => !kept.includes(path)), kept };
      },
      readRemotes: async () => [{ name: 'origin', fetchUrl: cloneUrl }], readPrefix: async () => 'app', sourceDirectory: async path => path,
      isIgnored: async () => ignored, readFile: async () => ({ content: Buffer.from('local'), mode: 0o100600 }),
      isFilesBlocked: () => blocked, isBlocked: () => false, filesBlockedMessage: 'files blocked', logger: { warn: message => log('warn', message) },
    });
    await assert.rejects(bindings.bind('machine', { directory: '/a', files: ['../x'] }), { code: 'invalid_path' });
    await assert.rejects(bindings.bind('other', { directory: '/a', files: [] }), { statusCode: 404 });
    log(await bindings.bind('machine', { directory: '/a', files: ['.env', '.env'] }));
    assert.equal(bindings.stateOf('machine', identity), 'ready');
    const calls = trace.length;
    await Promise.all([bindings.reconcile('machine'), bindings.reconcile('machine')]);
    assert.equal(trace.length, calls, 'unchanged files were sent again');
    prefix = 'app/deep';
    await bindings.reconcile('machine');
    log(bindings.views(node, status()));
    assert.equal(bindings.stateOf('machine', identity), 'files_refused');
    prefix = '';
    kept = ['app/.env'];
    bindings.forget('machine');
    await bindings.start();
    await bindings.reconcile('machine', true);
    log(bindings.views(node, status()), bindings.views(node, null));
    ignored = false;
    await assert.rejects(bindings.bind('machine', { directory: '/a', files: ['.env'] }), { code: 'path_not_ignored' });
    fail = true;
    log(await bindings.unbind('machine', identity));
    fail = false;
    await bindings.reconcile('machine');
    assert.deepEqual(node.satellite, []);
    return trace.map(row => JSON.stringify(row)).sort();
  } finally {
    machine.close();
    server?.close();
    server?.closeAllConnections();
    await rm(root, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(installed), await exercise(name => resolve(reference, 'lib', `${name}.js`)));
console.log('Satellite checkouts, restarts, cancellation, session starts, file delivery and policy match');
