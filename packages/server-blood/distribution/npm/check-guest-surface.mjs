import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const { WebSocket } = createRequire(resolve(reference, 'server.js'))('ws');
const load = path => import(pathToFileURL(path));

async function exercise(file) {
  const { createGuestSurfaceRuntime, isSurfaceGuest } = await load(file('surface'));
  const { GuestServiceError } = await load(file('service'));
  const guest = { id: 'sim', name: 'Sim', packageRoot: '/pkg', enabled: true, service: { entry: 'main.js', runtime: 'host', surface: true },
    capabilities: ['service'], capabilityGrants: ['service'] };
  const eligible = [guest, null, { ...guest, enabled: false }, { ...guest, capabilityGrants: [] }, { ...guest, service: undefined }].map(isSurfaceGuest);
  const calls = [], timers = [], held = [], pending = [];
  let status = 200, mode = 'open', origin = true, token = 'ok', next = 0;
  const openServiceRequest = async ({ method, path, body, query, headers, signal, accept }) => {
    if (path !== '/surface/frame' && method === 'POST') calls.push([method, path, JSON.parse(body), headers ?? null]);
    if (!query) {
      const data = path.endsWith('clipboard') ? { text: 'copied' } : path.endsWith('resize') ? { width: 5, height: 6 } : {};
      return { response: new Response(JSON.stringify(data), { status }), finished() {} };
    }
    calls.push(['poll', query.after, accept]);
    const frame = await new Promise((done, fail) => {
      pending.push(done);
      signal.addEventListener('abort', () => fail(new Error('aborted')));
    });
    if (frame instanceof Error) throw frame;
    return { response: frame, finished() {} };
  };
  const frame = (seq, headers = {}, body = `f${seq}`) => new Response(body, { headers: { 'content-type': 'image/png; x=1',
    'x-surface-seq': String(seq), 'x-surface-width': '10', 'x-surface-height': '20', ...headers } });
  const server = http.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const runtime = createGuestSurfaceRuntime({
    server, persistPath: '/x', idleStopMs: 1, findGuest: async id => id === 'sim' ? guest : null, openServiceRequest,
    uiAuthController: { get enabled() { return mode === 'auth'; }, ensureSessionToken: async () => token },
    isRequestOriginAllowed: async () => origin, holdService: id => { held.push(id); return () => held.push('released'); },
    rejectWebSocketUpgrade(socket, code, reason) { socket.end(`HTTP/1.1 ${code} ${reason}\r\ncontent-length: 0\r\n\r\n`); },
    createViewerId: () => `viewer-${++next}`, setTimer: (run, ms) => { timers.push({ run, ms }); return timers.at(-1); },
    clearTimer: timer => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); },
  });
  const until = async (test, what) => { for (let i = 0; !test(); i++) { assert(i < 400, `timed out: ${what}`); await new Promise(done => { setTimeout(done, 5); }); } };
  const url = id => `ws://127.0.0.1:${server.address().port}/api/guests/${id}/surface/ws`;
  const denied = async (id = 'sim') => {
    const socket = new WebSocket(url(id), { origin: 'http://other.test' });
    socket.on('error', () => undefined);
    const [, response] = await once(socket, 'unexpected-response');
    socket.terminate();
    return [response.statusCode, response.statusMessage];
  };
  const viewer = async () => {
    const seen = [];
    const socket = new WebSocket(url('sim'));
    socket.on('message', (data, binary) => seen.push(binary ? data.toString() : JSON.parse(data)));
    socket.on('close', code => seen.push(['closed', code]));
    await once(socket, 'open');
    await until(() => seen.length > 1, 'hello');
    return { socket, seen, say: message => socket.send(JSON.stringify(message)) };
  };
  const key = { type: 'key', action: 'down', key: 'a', code: 'KeyA', modifiers: { shift: false, ctrl: false, alt: false, meta: false } };
  const hover = { type: 'pointer', action: 'move', x: 0.1, y: 0.1, button: 0, buttons: 0, modifiers: key.modifiers };
  const has = (entry, test) => until(() => entry.seen.some(test), JSON.stringify([entry.seen, calls]));
  try {
    const refusals = [await denied('none')];
    origin = false; refusals.push(await denied()); origin = true;
    mode = 'auth'; token = null; refusals.push(await denied()); token = 'ok'; origin = false; refusals.push(await denied()); origin = true;
    const a = await viewer();
    const b = await viewer();
    await until(() => pending.length === 1, 'one poll for both viewers');
    pending.shift()(frame(4, { 'x-surface-title': 'Title', 'x-surface-agent-active': '1' }));
    await has(a, item => item === 'f4');
    a.say({ type: 'ack', seq: 4 });
    await until(() => pending.length === 1, 'second poll');
    pending.shift()(frame(1));
    await has(a, item => item === 'f1');
    await until(() => pending.length === 1, 'third poll');
    pending.shift()(new Response(null, { status: 204 }));
    await until(() => pending.length === 1, 'idle poll');
    assert(!b.seen.includes('f1'));
    a.say({ type: 'ack', seq: a.seen.filter(item => item.type === 'frame').at(-1).seq });

    a.say({ type: 'input', events: [hover] });
    a.say({ type: 'input', events: [key] });
    await has(a, item => item.type === 'control' && item.mine);
    b.say({ type: 'input', events: [key] });
    await until(() => b.seen.filter(item => item.type === 'control').length === 3, 'refused control');
    assert.equal(runtime.userControls('sim'), true);
    runtime.noteAgentActivity('sim');
    assert.equal(timers.length, 0);
    a.say({ type: 'clipboard-read', id: 'c1' });
    b.say({ type: 'clipboard-read', id: 'c2' });
    await has(a, item => item.type === 'clipboard');
    await has(b, item => item.type === 'error');
    status = 409; a.say({ type: 'input', events: [key] }); await has(a, item => item.code === 'INPUT_STALE');
    status = 500; a.say({ type: 'input', events: [key] }); await has(a, item => item.code === 'INPUT_REJECTED');
    status = 200;
    a.say('nonsense');
    await has(a, item => item.code === 'BAD_MESSAGE');
    a.say({ type: 'release' });
    await until(() => !runtime.userControls('sim'), 'release');
    a.say({ type: 'resize', width: 300, height: 200 });
    await has(a, item => item.type === 'resized');
    runtime.noteAgentActivity('sim');
    await has(b, item => item.controller === 'agent');
    const headers = [runtime.viewerHeaders('sim', 'viewer-1'), runtime.viewerHeaders('sim', 'x')];
    timers.shift().run();
    await until(() => runtime.sessionOf('sim').controller === 'none', 'agent hold');
    pending.shift()(new GuestServiceError('gone', 'DISABLED'));
    await has(a, item => item[0] === 'closed');
    await has(b, item => item[0] === 'closed');
    assert.equal(runtime.sessionOf('sim'), null);

    const c = await viewer();
    c.say({ type: 'input', events: [key] });
    await has(c, item => item.mine);
    c.socket.close();
    await until(() => held.length === 4, 'hold released after the last viewer');
    assert.deepEqual(calls.filter(call => call[1] === '/surface/control').at(-1)[2], { controller: 'none' });
    const d = await viewer();
    runtime.stop();
    await has(d, item => item[0] === 'closed');
    return { eligible, refusals, held, headers, calls, seen: [a.seen, b.seen, c.seen.slice(0, 3), d.seen], routes: calls.map(call => call[1]) };
  } finally { runtime.stop(); server.close(); server.closeAllConnections(); }
}
const own = await exercise(name => require.resolve(`@openchamber/web/server/lib/guests/${name}.js`));
assert.deepEqual(own, await exercise(name => resolve(reference, 'lib/guests', `${name}.js`)));
console.log('Surface admission, frames, acknowledgements, control handoff, input, resize, clipboard and shutdown match');
process.exit();
