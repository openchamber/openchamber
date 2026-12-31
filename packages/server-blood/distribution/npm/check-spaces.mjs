import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';

const [consumer, reference, previous] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = path => require.resolve(`@openchamber/web/server/lib/${path}`);
const oracle = path => join(resolve(reference), 'lib', path);
const load = (root, path) => import(pathToFileURL(root(`${path}.js`)).href);

function send(parts) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: 19099, path: '/grants', method: 'POST', agent: false }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    for (const part of parts) req.write(part);
    req.end();
  });
}

async function gatekeeper(file) {
  const child = spawn(process.execPath, [file, '127.0.0.1', '13128', '18080', '19099'], {
    stdio: ['ignore', 'pipe', 'inherit'], timeout: 10000,
  });
  const exit = once(child, 'exit');
  try {
    const lines = createInterface({ input: child.stdout });
    const [ready] = await Promise.race([once(lines, 'line'), exit]);
    assert.match(ready, /control 127\.0\.0\.1:19099/);
    const json = Buffer.from(JSON.stringify({ id: 'check', upstream: 'https://example.invalid', headers: { note: 'é' } }));
    const cut = json.indexOf('é') + 1;
    const split = await send([json.subarray(0, cut), json.subarray(cut)]);
    const exact = Buffer.concat([json, Buffer.alloc(1048576 - json.length, 32)]);
    return [split, await send([exact]), await send([exact, ' ']), await send([exact, '  '])];
  } finally {
    child.kill();
    await exit;
  }
}

const worker = 'spaces/gatekeeper-program.cjs';
if (previous) assert.equal((await gatekeeper(resolve(previous)))[0], 400);
assert.deepEqual(await gatekeeper(oracle(worker)), [200, 200, 200, 400]);
assert.deepEqual(await gatekeeper(installed(worker)), [200, 200, 400, 400]);
console.log('Gatekeeper: split UTF-8 intact, 1 MiB accepted, 1 extra byte refused');

async function consume(root) {
  const gate = require(root(worker));
  const ipv4 = { family: 4 };
  assert.equal(gate.chooseAddress([{ family: 6 }, ipv4]), ipv4);
  const { readBoundedResponseBytes, readBoundedResponseText } = await load(root, 'guests/response-body');
  const cancelled = [];
  const stream = () => new ReadableStream({
    start(sender) { sender.enqueue(Buffer.of(195)); sender.enqueue(Buffer.of(169)); },
    cancel() { cancelled.push(true); },
  });
  assert.deepEqual(await readBoundedResponseText(new Response(stream()), 1), { tooLarge: true });
  assert.deepEqual(await readBoundedResponseBytes(new Response(stream(), { headers: { 'content-length': '2' } }), 1), { tooLarge: true });
  assert.equal(cancelled.length, 2);
  const text = await readBoundedResponseText(new Response('é'), 2);
  const { createEventRate } = await load(root, 'guests/event-rate');
  let time = 0;
  const max = { events: 3, chars: 2 };
  const admit = createEventRate(max, () => time);
  const rate = [admit('a', 1), admit('a', 2), admit('b', 1)];
  max.chars = 10;
  rate.push(admit('a', 1), admit('a', 1));
  time = 1000;
  rate.push(admit('a', 1));
  const error = new Error('clock failed');
  assert.throws(() => createEventRate(max, () => { throw error; })('c', 1), e => e === error);
  const { assertTaskTextWithinLimits } = await load(root, 'projects/task-text-limits');
  const task = { name: ` ${'🌕'.repeat(40)} `, execution: { prompt: 'x'.repeat(20000) } };
  assert.equal(assertTaskTextWithinLimits(task), task);
  assert.throws(() => assertTaskTextWithinLimits({ name: task.name.trim() + 'a' }), /got 81/);
  const { worktreeSetupOf } = await load(root, 'projects/worktree-setup');
  const shared = { setupWorktree: ['untrusted'] };
  const personal = { setupWorktree: ['$ROOT_PROJECT_PATH', '${ROOT_WORKTREE_PATH}'] };
  const setup = worktreeSetupOf({ shared, personal, trust: { trusted: false } }, 'my path');
  assert.equal(setup.untrustedSkipped, shared.setupWorktree);
  const { createProjectIdFromPath, projectPathFromId, projectConfigFileStemOf } = await load(root, 'projects/project-id');
  const paths = ['/', 'C:\\my path\\', '/tmp/🌕/', 'a'.repeat(220)].map(path => {
    const id = createProjectIdFromPath(path);
    return [id, projectPathFromId(id), projectConfigFileStemOf(id)];
  });
  const { terminalPlainText } = await load(root, 'terminal/plain-text');
  const lines = ['\x1b🌕', 'a🌝\rabc\x1b[2Kx', '\x9dtitle\x9c👋\b!'].map(terminalPlainText);
  const { sanitizeTerminalHistoryChunk } = await load(root, 'terminal/history');
  const { consumeTerminalThemeQueries } = await load(root, 'terminal/theme-response');
  const replay = [];
  let history = '';
  let theme = { pending: '', modeEnabled: false };
  for (const chunk of ['text\x1b', ']10;', '?\x1b', '\\\x1b[?2031h\x1b[?2031', '$p\x1b[?997n']) {
    const part = sanitizeTerminalHistoryChunk(history, chunk);
    if (chunk === '?\x1b') assert.equal(part.pending, history);
    history = part.pending;
    theme = consumeTerminalThemeQueries(theme.pending, chunk, {
      modeEnabled: theme.modeEnabled, themeMode: 'light', foreground: '#ace',
    });
    replay.push([part.visible, theme]);
  }
  const { terminalChildEnv } = await load(root, 'terminal/child-env');
  const env = terminalChildEnv({ NODE_CHANNEL_FD: '3', OPENCHAMBER_UI_PASSWORD: 'test', TERM: 'linux' }, true);
  const { readWorkflowProcessStart } = await load(root, 'workflows/process-owner');
  const owner = await readWorkflowProcessStart(process.pid);
  assert.match(owner, /^linux:.+:\d+$/);
  const { finalWritesSettled, trackFinalWrite } = await load(root, 'nodes/final-writes');
  const writes = [];
  let done;
  trackFinalWrite(new Promise(resolve => { done = resolve; }));
  const settled = finalWritesSettled().then(() => writes.push('settled'));
  await new Promise(resolve => setImmediate(resolve));
  writes.push('finish');
  done();
  await settled;
  assert.deepEqual(writes, ['finish', 'settled']);
  const ws = await load(root, 'terminal/terminal-ws-protocol');
  const frame = ws.createTerminalWsControlFrame({ data: 'é' });
  assert.equal(ws.normalizeTerminalWsMessageToBuffer(frame), frame);
  const parsed = ws.readTerminalWsControlFrame([frame.subarray(0, 3), frame.subarray(3)]);
  const compressed = ws.createTerminalWsControlFrame('é'.repeat(2047), { gzip: true });
  const pty = await load(root, 'terminal/pty-provider');
  const backends = [];
  const spawnPty = () => {};
  const provider = await pty.loadTerminalPtyProvider('1.4.1', async name => {
    backends.push(name);
    if (name === 'bun-pty') throw error;
    return { spawn: spawnPty };
  }, () => false);
  assert.equal(provider.spawn, spawnPty);
  const events = [];
  let release;
  const raw = {
    _agent: {
      inSocket: { destroy() { events.push('destroy'); } },
      _conoutSocketWorker: { dispose() { events.push('dispose'); } },
      kill() { events.push('kill'); },
    },
    onExit(fn) { release = fn; }, onData() { assert.equal(this, raw); }, write(value) { events.push(value); },
  };
  const wrapped = pty.windowsPty(raw);
  wrapped.onData();
  wrapped.write('before');
  wrapped.kill();
  release();
  wrapped.write('after');
  return { text, rate, setup, paths, lines, replay, env, owner, parsed, compressed, backends, events };
}
assert.deepEqual(await consume(installed), await consume(oracle));
console.log('Guest streams and callbacks, task identity, terminal frames and PTY lifecycle match');
