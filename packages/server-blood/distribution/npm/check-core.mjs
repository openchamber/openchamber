import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));

const { unwrapOpenCodeResponse } = await load('opencode/response-envelope');
const stream = new ReadableStream();
const payload = Object.create({ data: stream });
assert.equal(unwrapOpenCodeResponse(payload), stream);
payload.cursor = payload;
assert.equal(unwrapOpenCodeResponse(payload), payload);
const cause = new Error('caller getter');
assert.throws(() => unwrapOpenCodeResponse({ get data() { throw cause; } }), error => error === cause);
const { assertPromptResponse } = await load('opencode/prompt-response');
await assert.rejects(assertPromptResponse(new Response(stream, { headers: { 'Content-Type': 'text/html' } })), /HTML/);
assert.equal((await stream.getReader().read()).done, true);

const { createUpstreamReadSignal } = await load('opencode/upstream-read-signal');
const response = new EventEmitter();
const signal = createUpstreamReadSignal({ res: response, timeoutMs: 0 });
response.emit('close');
assert(signal.aborted);
assert.equal(response.listenerCount('close'), 0);

const { createSharedHealthProbe, parseHealthWaitMs, waitForOpenCodeHealth } = await load('opencode/health-wait');
assert.deepEqual(['008', '999999', '0000000', 3, ' 20'].map(parseHealthWaitMs), [8, 8000, 0, 0, 0]);
let clock = 0;
const first = Promise.withResolvers();
const next = Promise.resolve({ healthy: true });
const get = createSharedHealthProbe({ probe: () => clock ? next : first.promise, now: () => clock });
assert.equal(get(), first.promise);
clock = 100;
assert.equal(get(), next);
first.reject(cause);
await assert.rejects(first.promise);
assert.equal(get(), next);
const pauses = [];
const unhealthy = { healthy: false };
assert.equal(await waitForOpenCodeHealth({
  waitMs: 111, now: () => clock, probe: async () => unhealthy,
  sleep: async ms => { pauses.push(ms); clock += ms; },
}), unhealthy);
assert.deepEqual(pauses, [100, 11]);

const { createLineSocket } = await load('event-stream/line-socket');
const frames = [];
const socket = Object.assign(new EventEmitter(), {
  readyState: 1, bufferedAmount: 3,
  send(text) { assert.equal(this, socket); frames.push(text); },
  close(code, reason) { frames.push([code, reason]); },
});
const lines = createLineSocket(socket);
lines.on('message', data => frames.push(data));
socket.emit('message', payload);
assert.equal(frames.shift(), payload);
lines.send('a');
lines.send('b');
assert.equal(lines.bufferedAmount, 5);
await setImmediate();
lines.send('last');
lines.close(1000, 'bye');
await setImmediate();
assert.deepEqual(frames, ['a\nb', 'last', [1000, 'bye']]);

const endpoint = await load('openchamber-account/endpoint');
assert.equal(endpoint.accountsEnabled({}), false);
assert.equal(endpoint.resolveAccountApiUrl({ OPENCHAMBER_ACCOUNT_API_URL: 'http://remote.test' }), null);
assert.equal(endpoint.resolveAccountApiUrl({ OPENCHAMBER_ACCOUNT_API_URL: 'http://[::1]:8012/path' }), 'http://[::1]:8012');

const { createAccountChannels, parseHookNotice } = await load('openchamber-account/channel');
const target = { apiUrl: 'https://example.test/other', token: 'fixture' };
const messages = [];
const opened = [];
const channels = createAccountChannels({
  openSocket(url, protocols) {
    assert.equal(url, 'wss://example.test/v1/account/channel');
    assert.deepEqual(protocols, ['openchamber.channel', 'token.fixture']);
    opened.push(socket);
    return socket;
  },
  logger: { warn() {} },
});
const listener = { onMessage: message => messages.push(message), onOpen: () => messages.push('open') };
const leave = channels.subscribe(target, listener);
socket.emit('open');
channels.subscribe(target, listener)();
await Promise.resolve();
assert.deepEqual(messages, ['open']);
const last = channels.subscribe(target, listener);
await Promise.resolve();
socket.emit('message', Buffer.from('broken'), false);
socket.emit('message', Buffer.from('{}'), true);
socket.emit('message', Buffer.from('{"t":"hook","instanceId":"i","extra":1}'), false);
assert.equal(messages.length, 4);
assert.equal(messages[2], messages[3]);
assert.deepEqual(parseHookNotice(messages[2]), { t: 'hook', instanceId: 'i' });
socket.emit('close', 4001);
leave();
last();
channels.subscribe(target, listener);
channels.stop();
assert.equal(opened.length, 1);

const { createLiveMembers } = await load('openchamber-account/live-members');
const members = createLiveMembers();
const changes = [];
const unsubscribe = members.onChange((_, ids) => changes.push(ids));
const current = { head: { digest: 'first' }, devices: [{ id: 'a', signPub: 'key' }, { id: 'b', revoked: true }] };
const keys = { members: async () => current };
assert(members.pending('owner'));
await members.observe(keys, ['owner', 'owner']);
assert.equal(changes.length, 1);
members.onChange((_, ids) => changes.push(ids));
assert.equal(changes[0], changes[1]);
assert(members.holds('owner', 'a'));
assert(!members.holds('owner', 'b'));
unsubscribe();
await members.observe({ members: async () => null }, ['owner']);
assert(members.pending('owner'));
await members.observe(keys, ['owner']);
assert.equal(changes.length, 3);

const { createBrowserDevices, BROWSER_DEVICES_FILE, BROWSER_LIVENESS_TTL_MS } = await load('openchamber-account/browser-devices');
const dataDir = await mkdtemp(join(tmpdir(), 'npm-browser-devices-'));
try {
  const devices = createBrowserDevices({ keys, dataDir, now: () => clock });
  const record = { deviceId: 'a', token: 'oc_app_fixture', apiUrl: target.apiUrl, encPub: 'public', signPub: 'key' };
  devices.save('owner', 'first', record);
  if (process.platform !== 'win32') assert.equal((await stat(join(dataDir, BROWSER_DEVICES_FILE))).mode & 0o077, 0);
  assert.deepEqual(devices.find('owner', target.apiUrl, ['absent', 'first']), { ...record, keyId: 'first' });
  const mismatch = await devices.membership('owner', 'a', 'other', false);
  assert.equal(mismatch.members, current);
  assert.equal(mismatch.status, 'other_key');
  const check = devices.isLive('owner', 'a');
  assert.equal(check, devices.isLive('owner', 'a'));
  assert(await check);
  devices.settle('owner', new Set());
  assert(!devices.vouch('owner', 'a', 0));
  current.devices[0].revoked = true;
  clock += BROWSER_LIVENESS_TTL_MS;
  assert(!await devices.isLive('owner', 'a'));
  assert.equal(devices.find('owner', target.apiUrl, ['first']), null);
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
const { parseSseEventEnvelope, sendMessageStreamWsFrame, resolveMessageStreamWsHeartbeat } = await load('event-stream/protocol');
assert.equal(parseSseEventEnvelope('data: {'), null);
assert.deepEqual(parseSseEventEnvelope('event: ignored\ndata: {"id":"outer",\ndata: "payload":{"id":"鳥","location":{"directory":"dir"}}}'),
  { eventId: '鳥', directory: 'dir', payload: { id: '鳥', location: { directory: 'dir' } } });
assert.deepEqual(resolveMessageStreamWsHeartbeat('45000', 15000), { intervalMs: 30000, upstreamAware: true });
assert.deepEqual(resolveMessageStreamWsHeartbeat(null, 15000), { intervalMs: 15000, upstreamAware: false });
frames.length = 0;
socket.bufferedAmount = 13 * 1024 * 1024;
assert(sendMessageStreamWsFrame(socket, 1));
assert(sendMessageStreamWsFrame(socket, 2));
assert.equal(frames.length, 3);
assert.equal(JSON.parse(frames[1]).type, 'backpressure');
socket.bufferedAmount = 17 * 1024 * 1024;
assert(!sendMessageStreamWsFrame(socket, 3));
assert.equal(frames.at(-1)[0], 1013);

const { createReplayRing } = await load('event-stream/replay-ring');
const evictions = [];
const ring = createReplayRing(2, 8, item => evictions.push(item));
const entries = [3, 3, 3, 7, 9].map((bytes, sequence) => ({ bytes, sequence }));
for (const item of entries.slice(0, 3)) ring.push(item);
assert.equal(ring.entries()[0], entries[1]);
assert.equal(evictions[0], entries[0]);
ring.push(entries[3]);
ring.push(entries[4]);
assert.deepEqual(evictions, entries);
assert.deepEqual(ring.entries(), []);

const { createTurnBoundaryOrder } = await load('event-stream/turn-boundary-order');
const stale = createTurnBoundaryOrder();
const event = { type: 'session.execution.started', durable: { aggregateID: 's', seq: 4 }, data: { sessionID: 's' } };
assert(!stale(null));
assert(!stale(event));
assert(stale(event));
assert(!stale({ ...event, type: 'session.deleted' }));
assert(!stale(event));

const { guardOpenCodeFetch, noticeWhenSent } = await load('opencode-trust/fetch-guard');
const sent = [];
const input = new Request('http://localhost/api/test?name=x', { method: 'POST', body: '{"a":1}' });
const init = { headers: { 'X-Example': 'ok' } };
assert.equal(noticeWhenSent(init, () => sent.push('notice')), init);
const guarded = guardOpenCodeFetch({
  buildOpenCodeUrl: path => new URL(path, input.url),
  getOpenCodeAuthHeaders: () => ({}),
  fetchImpl: async (target, options) => {
    assert.equal(options, init);
    sent.push(target);
    return new Response('ok');
  },
  openCodeTrust: { async refusalFor(request) {
    assert.equal(request.headers['x-example'], 'ok');
    assert.deepEqual(await request.readBody(), { a: 1 });
    return { status: 409, body: { error: 'refused' } };
  } },
});
assert.equal((await guarded(input, init)).status, 409);
assert(!input.bodyUsed);
assert.deepEqual(sent, []);
await guarded('http://other.test', init);
assert.deepEqual(sent, ['notice', 'http://other.test']);

const { holdSessionLocationDuringMove, withSessionLocation } = await load('openchamber-sessions/session-location-gate');
const moving = new EventEmitter();
const calls = [];
await holdSessionLocationDuringMove({ method: 'POST', url: '/api/session/s/move' }, moving, () => calls.push('move'));
const later = withSessionLocation('s', async () => calls.push('same'));
await withSessionLocation('other', async () => calls.push('other'));
assert.deepEqual(calls, ['move', 'other']);
moving.emit('close');
await later;
assert.equal(calls.at(-1), 'same');
console.log('Node ownership, stream cancellation, socket batching, subscriptions, device revocation, replay, trust and move serialization passed.');
