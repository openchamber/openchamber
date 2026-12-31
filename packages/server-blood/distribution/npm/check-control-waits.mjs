import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib/openchamber-control', `${name}.js`)));
const { dispatchWatch, dispatchWait, runWaitAction } = await load('waits');
const { createWaitingOn } = await load('waiting-on');
const { OpenChamberControlError } = await load('error');
const status = code => e => e instanceof OpenChamberControlError && e.statusCode === code;
const signal = new AbortController().signal;
const runtime = {
  execute(owner, action, input) {
    assert.equal(this, runtime);
    assert.equal(owner, 's');
    return action === 'watch.list' ? { subscriptions: [{ watchId: 'w' }] } : input;
  },
};
const usage = async (input, options) => {
  assert.equal(options.signal, signal);
  assert.equal(input.providerId, 'sample');
  return { providers: [{ ok: true, usage: { windows: { daily: {} } } }] };
};
const passthrough = {};
assert.equal(await dispatchWatch(runtime, 's', 'watch.read', passthrough, null), passthrough);
assert.deepEqual(await dispatchWatch(runtime, 's', 'watch.start', {}, null), { minutes: 5, mode: 'batch' });
assert.deepEqual(await dispatchWatch(runtime, 's', 'watch.start', { providerId: 'sample' }, usage, signal),
  { providerId: 'sample', mode: 'quota', window: 'daily' });
assert.deepEqual(await dispatchWatch(runtime, 's', 'watch.stop', {}, null), { watchId: 'w' });
await assert.rejects(dispatchWatch(runtime, 's', 'watch.start', { providerId: 'sample' }, async () => ({ providers: [] })), status(503));
const events = [];
const request = {
  sessionID: 's', input: { waitId: 'wait_old', args: { when: [{ session: 'a' }, { task: 'b' }] } },
  action: 'wait.start', prWatch: null, resolveDirectory: async () => '/test',
  extensionWaits: {
    startWait({ args }) { events.push(args.note); return { waiting: { waitId: 'wait_new' } }; },
    stopWaits(id, wait) { events.push([id, wait]); return { stopped: 1, waiting: [] }; },
    listWaits() { return { sources: [{ source: 'alarm' }], waiting: [{ waitId: 'a' }, { waitId: 'b' }] }; },
  },
};
await runWaitAction(request);
assert.deepEqual(events, ['Session a finished or Task b finished', ['s', 'wait_old']]);
assert.equal(request.input.args.note, undefined);
await assert.rejects(dispatchWait({ ...request, action: 'wait.stop', input: {} }), status(400));
assert.equal((await dispatchWait({ ...request, action: 'wait.list' })).sources[0].params.note.required, false);
const hold = createWaitingOn({ readPendingRequests: () => ({ s: {
  pages: [{ title: 'Page' }], forms: [{ fields: [{ hidden: true, title: 'ignore' }, { title: ' Q ' }] }], permissions: [],
} }), isRunning: async () => true });
const result = { promptDispatched: true };
assert.equal(hold.withPromptHold('s', false, result, true), result);
assert.equal(hold.withPromptHold('s', true, result, true).waitingOn.length, 2);
assert.deepEqual(hold.withPromptHold('s', true, result, false).waitingOn, [{ kind: 'form', title: '', questions: ['Q'] }]);
console.log('control watches, usage, wait replacement and held prompts passed');
