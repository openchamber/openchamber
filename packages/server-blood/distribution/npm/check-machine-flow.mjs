import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate } from 'node:timers/promises';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const { WebSocket, WebSocketServer } = createRequire(resolve(reference, 'server.js'))('ws');
const name = 'lib/nodes/upstream-socket.js';
async function exercise(path) {
  const api = await import(pathToFileURL(path));
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const url = `ws://127.0.0.1:${server.address().port}/socket`;
  const received = [];
  try {
    const remote = once(server, 'connection');
    const opening = api.openWsUpstream({ url, protocols: ['v1'], headers: { 'x-flow': 'machine' } });
    const [machine, request] = await remote;
    assert.equal(request.headers['x-flow'], 'machine');
    machine.send('early');
    const upstream = await opening;
    assert.equal(upstream.protocol, 'v1');
    const local = once(server, 'connection');
    const browser = new WebSocket(url);
    browser.on('message', (data, binary) => received.push([data.toString(), binary]));
    const [client] = await local;
    await once(browser, 'open');
    const early = once(browser, 'message');
    const join = api.joinSockets(client, upstream, { highWaterBytes: 1 });
    await early;
    const frame = once(machine, 'message');
    browser.send(Buffer.from([0, 255, 7]));
    assert.deepEqual(await frame, [Buffer.from([0, 255, 7]), true]);
    const closing = once(browser, 'close');
    machine.send('last');
    machine.close(4001, 'done');
    assert.deepEqual(await closing, [4001, Buffer.from('done')]);
    await setImmediate();
    assert.deepEqual(received, [['early', false], ['last', false]]);
    const relay = { readyState: 1, bufferedAmount: 4, send() {}, protocol: 'relay' };
    const waiting = api.openRelayUpstream(() => relay, { highWater: 2, stallMs: 0 });
    relay.onopen();
    const tunnel = await waiting;
    await assert.rejects(tunnel.send({ data: 'slow', binary: false }), /stopped taking data/);
    const done = Promise.withResolvers();
    const log = [];
    let message;
    let close;
    const stalled = {
      send: () => done.promise, onMessage() {}, onClose() {},
      terminate: () => log.push('drop'), close: (code, reason) => log.push([code, reason]),
      pause() {}, resume() {},
    };
    const controlled = api.joinSockets({
      on: (_, listener) => { message = listener; }, once: (_, listener) => { close = listener; },
      pause: () => log.push('pause'), resume: () => log.push('resume'), close: code => log.push(code),
    }, stalled, { highWaterBytes: 2, maxQueuedBytes: 4 });
    message(Buffer.from('é'), false);
    close(1006, Buffer.from('ended'));
    assert.equal(controlled.state().directions.toMachine, 'draining');
    done.resolve();
    await setImmediate();
    assert.deepEqual(log, ['pause', [1000, 'ended']]);
    return { log, received, state: join.state(), final: controlled.state() };
  } finally {
    for (const socket of server.clients) socket.terminate();
    server.close();
  }
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${name}`)), await exercise(resolve(reference, name)));
console.log('Real WebSocket handshake, early messages, binary forwarding, drain, close mapping and relay stall match');
