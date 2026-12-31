import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path, { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const { WebSocket } = createRequire(resolve(reference, 'server.js'))('ws');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const load = file => import(pathToFileURL(file));
const wait = ms => new Promise(done => { setTimeout(done, ms); });

async function exercise(file) {
  const { createTerminalRuntime } = await load(file('runtime'));
  const { createTerminalWsControlFrame: encode, readTerminalWsControlFrame: decode } = await load(file('terminal-ws-protocol'));
  const ptys = [], trace = [];
  let gate, changes = 0, asked = 0;
  const provider = { backend: 'node-pty', async spawn(executable, args, options) {
    asked++;
    await gate;
    const data = new Set(), exit = new Set();
    const pty = { pid: 0, args, options, writes: [], kills: [], sizes: [], write: text => pty.writes.push(text), resize: (...size) => pty.sizes.push(size),
      kill: signal => { pty.kills.push(signal ?? null); if (!signal) pty.exit(0); },
      onData: run => { data.add(run); return { dispose: () => data.delete(run) }; }, onExit: run => { exit.add(run); return { dispose: () => exit.delete(run) }; },
      say: text => { for (const run of data) run(text); }, exit: (exitCode, signal) => { for (const run of [...exit]) run({ exitCode, signal }); } };
    ptys.push(pty);
    return pty;
  } };
  const app = express();
  app.use(express.json());
  const server = http.createServer(app);
  process.env.OPENCHAMBER_UI_PASSWORD = 'local';
  const runtime = createTerminalRuntime({
    app, server, path, uiAuthController: null, buildAugmentedPath: () => '/usr/bin:/bin', searchPathFor: name => `/bin/${name}`, isExecutable: name => /^\/bin\/(ba)?sh$/.test(name),
    fs: { promises: { readFile: async () => '/bin/bash\n', stat: async cwd => { if (cwd === '/gone') throw Object.assign(new Error(), { code: 'ENOENT' }); return { isDirectory: () => cwd !== '/file' }; } }, statSync: fs.statSync },
    isRequestOriginAllowed: async () => true, rejectWebSocketUpgrade: socket => socket.destroy(), loadPtyProvider: () => provider, terminalTerminationGraceMs: 50,
    shutdownProcesses: async terminals => { trace.push(['shutdown', terminals.length]); }, TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: 60_000, broadcastUiEvent: () => { changes++; },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `127.0.0.1:${server.address().port}/api/terminal`;
  const call = async (method, route, body) => {
    const response = await fetch(`http://${base}/${route}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const answer = [response.status, await response.json()];
    trace.push([method, route, JSON.parse(JSON.stringify(answer).replace(/"createdAt":\d+/g, '"createdAt":1'))]);
    return answer;
  };
  const connect = async () => {
    const socket = new WebSocket(`ws://${base}/ws`);
    const seen = [];
    socket.on('message', raw => seen.push(decode(raw)));
    await once(socket, 'open');
    return { socket, seen, say: message => socket.send(encode({ v: 3, ...message })) };
  };
  const got = async (seen, count) => { for (let i = 0; seen.length < count; i++) { assert(i < 400, `expected ${count} frames: ${JSON.stringify(seen).slice(0, 500)}`); await wait(5); } };
  const create = (sessionId, fields) => call('POST', 'create', { sessionId, cwd: '/repo', ...fields });
  const action = (actionId, executionId = 'e') => ({ purpose: { type: 'project-action', actionId, executionId } });
  try {
    for (const fields of [{ cwd: '' }, { cwd: '/gone' }, { cwd: '/file' }, { cwd: 1 }, { cols: 0 }, { rows: 501 }, { loginShell: 1 }, { shell: 'nope' }, { mode: 'x' }, { mode: 'command' },
      { command: 'x' }, { purpose: 'x' }, { purpose: { type: 'project-action' } }, { purpose: { type: 'project-action', actionId: 'a' } }, { sessionId: 'x'.repeat(129) }]) {
      assert.equal((await create('bad', fields))[0], 400, JSON.stringify(fields));
    }
    let open;
    gate = new Promise(done => { open = done; });
    const twins = [create('one')];
    for (let i = 0; !asked; i++) { assert(i < 400, 'the terminal never started'); await wait(5); }
    twins.push(create('one'));
    assert.equal((await create('one', { shell: 'bash' }))[0], 400);
    open();
    await Promise.all(twins);
    assert.equal(ptys.length, 1, 'one terminal started twice');
    for (const name of ['OPENCHAMBER_UI_PASSWORD', 'OPENCHAMBER_UI_PASSWORD_FILE']) assert(ptys[0].args.includes(name) && !(name in ptys[0].options.env));
    for (const fields of [{ cwd: '/other' }, { mode: 'command', command: 'ls' }, action('a')]) assert.equal((await create('one', fields))[0], 400);
    const [pty] = ptys;
    const a = await connect();
    a.say({ t: 'attach', s: 'one' });
    await got(a.seen, 2);
    pty.say('\ud83d');
    pty.say('\ude00 hello\r\n');
    await got(a.seen, 4);
    a.say({ t: 'write', s: 'one', d: 'ls\r' });
    a.say({ t: 'write', s: 'one', d: '' });
    a.say({ t: 'write', s: 'none', d: 'x' });
    a.say({ t: 'attach' });
    a.say({ t: 'ping' });
    a.socket.send('text');
    a.socket.send(Buffer.from([1, 91, 93]));
    await got(a.seen, 9);
    await call('POST', 'one/resize', { cols: 100, rows: 30 });
    await call('POST', 'one/resize', { cols: 'x' });
    pty.say('\x1b[?2031h');
    await call('POST', 'one/appearance', { themeMode: 'light' });
    const read = runtime.readTerminal('one');
    trace.push([read.text, read.retainedBytes, read.truncated, runtime.readTerminal('one', { maxBytes: 3 }).text, runtime.readTerminal('x')]);

    await call('POST', 'one/restart', { shell: 'bash' });
    pty.say('late');
    ptys[1].say('fresh');
    ptys[1].exit(3, 9);
    await got(a.seen, 13);
    a.say({ t: 'write', s: 'one', d: 'x' });
    await got(a.seen, 14);
    await create('one');
    ptys[2].say('é'.repeat(300_000));
    const long = runtime.readTerminal('one', { maxBytes: 1e9 });
    trace.push([long.retainedBytes, long.truncated, long.text.length]);
    const b = await connect();
    b.say({ t: 'attach', s: 'one', z: 1 });
    await wait(60);
    await create('act', action('build'));
    assert.equal((await create('again', action('build')))[1].sessionId, 'act');
    ptys.at(-1).exit(0);
    assert.equal((await create('again', action('build', 'f')))[1].sessionId, 'again');
    await create('cmd', { mode: 'command', command: ' ls ' });
    assert.equal((await call('POST', 'cmd/restart', {}))[0], 400);
    for (let i = 0; i < 17; i++) await create(`n${i}`);
    assert.equal((await create('full'))[0], 429);
    await call('GET', 'sessions?cwd=/repo/.');
    await call('GET', 'shells');
    await call('POST', 'touch', { sessionIds: ['one', 'x', 1] });
    await call('DELETE', 'one');
    await call('DELETE', 'one');
    await call('POST', 'force-kill', { sessionId: 'cmd' });
    await call('POST', 'force-kill', {});
    await runtime.shutdown();
    assert.equal((await create('late'))[0], 400);
    return { trace, changes, seen: a.seen, second: b.seen.filter(Boolean), ptys: ptys.map(item => [item.args, item.writes, item.kills, item.sizes]) };
  } finally {
    delete process.env.OPENCHAMBER_UI_PASSWORD;
    await runtime.shutdown();
    server.close(); server.closeAllConnections();
  }
}
const own = await exercise(name => require.resolve(`@openchamber/web/server/lib/terminal/${name}.js`));
assert.deepEqual(own, await exercise(name => resolve(reference, 'lib/terminal', `${name}.js`)));
console.log('Terminal creation, conflicts, streams, history limits, restart, actions, capacity and shutdown match');
process.exit();
