import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { text } from 'node:stream/consumers';

const dir = pathToFileURL(resolve(process.argv[2], 'lib/spaces') + '/');
const load = name => import(new URL(`${name}.js`, dir));
const { SpaceError } = await load('errors');
const { runCommand } = await load('run-command');
const { createSpaceServerChannel, createSpaceToken } = await load('space-server');
const { createGatekeeperChannel, GATEKEEPER_PROGRAM } = await load('gatekeeper-channel');
const { SPACE_SERVER_PORT, GATEKEEPER_CONTROL_PORT, IMAGE_CURL } = await load('layout');
const id = '123456789abc';
const replies = [];
const calls = [];
const servers = [];
const waits = [];
const wait = async ms => { waits.push(ms); };
const failure = code => error => error instanceof SpaceError && error.code === code;
const exec = async (target, [file, ...args], options) => {
  assert.equal(target, id);
  assert.equal(file, IMAGE_CURL);
  const control = options.stdin.includes(`:${GATEKEEPER_CONTROL_PORT}/`);
  assert.equal(options.target, control ? 'gatekeeper' : undefined);
  assert.equal(options.timeoutMs, options.stdin.includes('/health') ? 13000 : 30000);
  return runCommand('/bin/curl', args, { ...options, env: {} });
};
try {
  for (const port of [SPACE_SERVER_PORT, GATEKEEPER_CONTROL_PORT]) {
    const server = createServer(async (req, res) => {
      calls.push([port, req.method, req.url, req.headers['content-type'], await text(req)]);
      const [status, data] = replies.shift();
      res.writeHead(status, { 'X-Trace': ['a', 'b'] });
      res.end(JSON.stringify(data));
    });
    server.listen(port, '127.0.0.1');
    servers.push(server);
    await once(server, 'listening');
  }
  const server = createSpaceServerChannel({ exec, wait });
  const control = createGatekeeperChannel({ exec, wait });
  replies.push([200, {}], [200, { isOpenCodeReady: true }], [503, {}], [200, {}]);
  await server.waitUntilReady(id);
  await control.waitUntilReady(id);
  assert.deepEqual(waits, [500, 250]);
  replies.push([201, 'sent'], [200, {}], [200, {}], [403, 'denied']);
  const answer = await server.request(id, { path: '/test', method: 'PUT', body: 'a\n"b"' });
  assert.deepEqual(answer.headers['x-trace'], ['a', 'b']);
  assert.equal(answer.status, 201);
  assert.equal(calls.at(-1)[4], 'a\n"b"');
  await control.setNetwork(id, { mode: 'allowlist' });
  await control.addGrant(id, { id: 'public', upstream: null });
  assert.deepEqual(JSON.parse(calls.at(-1)[4]), { id: 'public', upstream: null });
  await assert.rejects(control.setNetwork(id, { mode: 'open' }), failure('gatekeeper_refused'));
  replies.push([200, { domains: [1, {}, null, 'a'], grants: [], mode: 'unknown' }],
    [200, { records: [{ host: 'x'.repeat(300), port: 12, extra: 'ignored' }, null], dropped: -1 }],
    [200, { domains: [] }]);
  assert.deepEqual(await control.readPolicy(id), { mode: 'allowlist', domains: ['1', 'a'], grants: [] });
  const journal = await control.readJournal(id);
  assert.equal(journal.records[0].host.length, 256);
  assert.equal(journal.records[0].port, 12);
  assert.equal(journal.records[1].port, 0);
  assert.equal(journal.dropped, 0);
  assert(!('extra' in journal.records[0]));
  await assert.rejects(control.readPolicy(id), failure('gatekeeper_answer_unreadable'));
  await assert.rejects(control.writeProgram(id, { bindAddress: '::' }), failure('gatekeeper_address_unknown'));
  assert(GATEKEEPER_PROGRAM.length > 1000);
  const token = createSpaceToken();
  assert.match(token, /^[\w-]{43}$/);
  const read = stdout => createSpaceServerChannel({ exec: async () => ({ code: 0, stdout, stderr: '' }) }).readToken(id);
  assert.equal(await read(` ${token}\n`), token);
  await assert.rejects(read('short'), failure('space_token_unreadable'));
  const reason = new Error('IO');
  const failed = createSpaceServerChannel({ exec: async () => { throw reason; } });
  await assert.rejects(failed.waitUntilReady(id), error => error === reason);
  assert.equal(replies.length, 0);
  console.log(JSON.stringify({ calls, waits }));
} finally {
  for (const server of servers) server.close();
}
