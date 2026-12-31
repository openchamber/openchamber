import assert from 'node:assert/strict';
import { getEventListeners, once } from 'node:events';
import { Readable, Writable, PassThrough } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { Worker, isMainThread } from 'node:worker_threads';
import { binding } from './subpaths/native.ts';

const invoke = binding('probe.invoke');
const asyncInvoke = binding('probe.async');
const bind = binding('probe.bind');
const pipe = binding('probe.pipe');
const owner = Object.freeze({ id: Symbol() });
const problem = new Error('callback failed');

assert.equal(invoke, binding('probe.invoke'));
assert.equal(invoke.length, 0);
assert.deepEqual(Object.getOwnPropertyDescriptor(binding('account.beforePushDeadline'), 'length'), {
  value: 1, writable: false, enumerable: false, configurable: true,
});
assert.equal(binding('github.remoteParser')({}).length, 1);
for (const name of ['toString', '__proto__', 'probe.missing']) {
  assert.throws(() => binding(name), new ReferenceError(`Unknown OpenChamber binding: ${name}`));
}
assert.throws(() => invoke(), new TypeError('Missing callback'));
await assert.rejects(asyncInvoke(), new TypeError('Missing callback'));
for (const receiver of [undefined, null, false, -0, 1, 'text', Symbol(), 1n, owner]) {
  assert.equal(invoke.call(receiver, function () { return this; }), receiver);
}
assert.equal(invoke(() => invoke(() => owner)), owner);
for (const count of [0, 1, 101, 1024]) {
  const values = Array.from({ length: count }, (_, index) => index % 2 ? owner : index);
  const received = invoke((...args) => args, ...values);
  assert.equal(received.length, count);
  values.forEach((value, index) => assert.equal(received[index], value));
}
assert.equal(bind(owner).call({}, function () { return this; }), owner);
assert.throws(() => invoke(() => { throw problem; }), error => error === problem);
assert.throws(() => binding('account.beforePushDeadline')({
  get deadlineAt() { throw problem; },
}), error => error === problem);
await assert.rejects(asyncInvoke(() => { throw problem; }), error => error === problem);
await assert.rejects(asyncInvoke(async () => { throw problem; }), error => error === problem);
assert.equal(await asyncInvoke(async () => invoke(() => owner)), owner);
const deferred = Promise.withResolvers();
const resumed = binding('probe.resume').call(owner, deferred.promise);
await setImmediate();
global.gc();
deferred.resolve(function () { return invoke(() => this); });
assert.equal(await resumed, owner);

const clock = () => invoke(() => 42);
const make = binding('spaces.eventRate');
const limiter = make({ events: 1, chars: 4 }, clock);
assert.equal(limiter(owner, 2), true);
assert.equal(limiter(owner, 2), false);
assert.equal(make({ events: 1, chars: 4 }, clock)(owner, 2), true);
assert.equal(binding('git.forkName')('a b'), 'pr-a-b');
assert.deepEqual(binding('other.resolveByteRange')('bytes=1-3', 10), { kind: 'range', start: 1, end: 3 });
const live = new Map();
const devices = binding('core.observeMembers')(new Map(), live, owner, {
  head: { digest: 'first' }, devices: [{ id: owner }],
});
assert.equal(live.get(owner), devices);
assert(devices.has(owner));

const chunk = Buffer.from([0, 255, 13]);
const sink = new Writable({
  highWaterMark: 1,
  write(value, _, done) {
    assert.equal(value, chunk);
    queueMicrotask(done);
  },
});
const controller = new AbortController();
await pipe(Readable.from([chunk]), sink, controller.signal);
assert(sink.writableFinished);
assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
const input = new PassThrough();
const output = new PassThrough();
const transfer = pipe(input, output, controller.signal);
controller.abort(problem);
await assert.rejects(transfer, { name: 'AbortError' });
assert(input.destroyed && output.destroyed);
assert.equal(getEventListeners(controller.signal, 'abort').length, 0);

function unrootedBindingCycle() {
  const capture = {};
  capture.fn = bind(capture);
  return new WeakRef(capture);
}
const weak = unrootedBindingCycle();
for (let i = 0; i < 10 && weak.deref(); i++) {
  await setImmediate();
  global.gc();
}
assert.equal(weak.deref(), undefined);
if (isMainThread) {
  const worker = new Worker(new URL(import.meta.url));
  assert.deepEqual(await once(worker, 'exit'), [0]);
  console.log('Node-API: all five families, callbacks, streams, cancellation and GC passed in two isolates');
}
