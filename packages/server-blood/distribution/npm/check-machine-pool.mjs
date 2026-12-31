import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, IncomingMessage } from 'node:http';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)).href);
  const { createNodeProjectsReader } = await load('node-self/projects');
  const { machineProjectName } = await load('nodes/project-name');
  const { nodeWaitUpdate, adaptWaitSnapshot } = await load('nodes/extension-waits');
  const { quiet, createMachineSockets } = await load('nodes/machine-sockets');
  const { NodeError } = await load('nodes/errors');
  const projects = await createNodeProjectsReader({
    readProjects: async () => [{ path: 'c:\\root', id: 'one' }, { path: '/other', label: 'Two' }],
    readRemotes: async path => {
      if (path === '/other') throw new Error('unavailable');
      return [{ name: 'origin', fetchUrl: 'https://example.org/org/repo.git' }];
    },
    readWorktrees: async path => [{ path, branch: 'main' }, { path: '/tree', branch: '', pinnedAt: 12 }],
    readPrefix: async () => 'sub',
    readDefaultBranch: async () => 'main',
  })();
  assert(projects[0].identity);
  assert.equal(projects[1].identityUnread, true);
  const hub = async () => ['other', 'sub'].map(prefix => ({ prefix, identity: projects[0].identity, name: prefix }));
  assert.equal(await machineProjectName(projects, hub, 'C:/root/child'), 'sub');
  assert.equal(await machineProjectName(projects, hub, '/tree/child'), 'child');
  assert.equal(await machineProjectName(projects.slice(0, 1), hub, '/tree/child'), 'sub');
  const calls = [];
  const index = { sessionDropCode(...params) {
    assert.equal(this, index);
    calls.push(params);
    return params[2] === '/skip' ? 'collision' : null;
  } };
  const wait = { sessionID: 'session', directory: '/root', waitId: '1', extension: 'tool', source: 'tool', title: 'Test',
    label: null, startedAt: 1, status: 'waiting' };
  const properties = { revision: 3, sessionID: 'session', waits: [wait, { ...wait, directory: '/skip' }] };
  const machine = 'aabbcc112233';
  const snapshot = adaptWaitSnapshot(machine, index)(properties);
  assert.equal(snapshot.waits.length, 1);
  assert.equal(nodeWaitUpdate(machine, index, { properties }), null);
  const update = nodeWaitUpdate(machine, index, { properties: { ...properties, waits: [wait] } });
  assert.equal(update.properties.waits[0].directory, snapshot.waits[0].directory);
  assert.equal(wait.directory, '/root');
  const requests = [];
  const pending = [];
  const full = Promise.withResolvers();
  const server = createServer((req, res) => {
    requests.push(req.url);
    if (req.url === '/health') {
      res.statusCode = req.headers['x-machine'] ? 200 : 401;
      res.end(JSON.stringify({ serverId: 'expected' }));
    } else if (req.url === '/held') {
      pending.push(res);
      if (pending.length === 8) full.resolve();
    } else req.pipe(res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const sockets = [];
  const pool = createMachineSockets({ headers: { 'x-machine': 'yes' }, bareHeaders: {}, dial() {
    const socket = connect(server.address().port, '127.0.0.1');
    sockets.push(socket);
    assert.equal(quiet(socket), socket);
    return socket;
  } });
  try {
    pool.expect('expected');
    const data = Buffer.from([0, 127, 255]);
    for (const body of [Readable.from([data]), data]) {
      const response = await pool.request({ path: '/echo', method: 'POST', headers: {}, body });
      assert(response instanceof IncomingMessage);
      assert.deepEqual(await buffer(response), data);
    }
    assert.equal(sockets.length, 1);
    const held = Promise.all(Array.from({ length: 8 }, () => pool.request({ path: '/held', headers: {} }).then(buffer)));
    await full.promise;
    const abort = new AbortController();
    const queued = pool.request({ path: '/cancelled', headers: {}, signal: abort.signal });
    const reason = new Error('cancelled');
    abort.abort(reason);
    await assert.rejects(queued, error => error === reason);
    for (const res of pending) res.end();
    await held;
    const handed = await pool.hand(3000);
    assert.equal(handed, sockets.at(-1));
    pool.expect('other');
    await assert.rejects(pool.hand(3000), error => error instanceof NodeError && error.code === 'server_mismatch');
    pool.close();
    assert.equal(handed.destroyed, false);
    return { projects, snapshot, update, calls, requests: requests.sort(), sockets: sockets.length };
  } finally {
    pool.close();
    for (const socket of sockets) socket.destroy();
    server.close();
  }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Real machine streams, reuse, saturation, cancellation, handoff, identity, project lookup and waits match');
