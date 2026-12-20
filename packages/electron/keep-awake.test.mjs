import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createKeepAwake, createWindowsStayAwake, watchLocalWork } from './keep-awake.mjs';

test('a silent open work stream goes unknown and reconnects after its last heartbeat', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const connections = [];
  const getRequest = (_url, _options, onResponse) => {
    const request = Object.assign(new EventEmitter(), {
      destroyed: false,
      destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        this.emit('close');
      },
    });
    const response = Object.assign(new EventEmitter(), {
      statusCode: 200,
      headers: { 'content-type': 'application/octet-stream' },
    });
    connections.push({ request, response, open: () => onResponse(response) });
    return request;
  };
  const reported = [];
  const stop = watchLocalWork(() => 'http://localhost:3000', () => '', (value) => reported.push(value), getRequest);
  try {
    const first = connections[0];
    first.open();
    first.response.emit('data', Buffer.from([1, 3]));
    t.mock.timers.tick(10_000);
    first.response.emit('data', Buffer.from([3]));
    t.mock.timers.tick(14_999);
    assert.equal(first.request.destroyed, false);
    assert.deepEqual(reported, [true]);
    t.mock.timers.tick(1);
    assert.equal(first.request.destroyed, true);
    assert.deepEqual(reported, [true, null]);

    t.mock.timers.tick(1_000);
    connections[1].open();
    connections[1].response.emit('data', Buffer.from([0]));
    first.response.emit('data', Buffer.from([1]));
    assert.deepEqual(reported, [true, null, false]);
  } finally {
    stop();
  }
});

function desktop(settings = {}, platform = 'darwin') {
  const held = new Set();
  let nextId = 0;
  let report;
  const connections = [];
  let battery = true;
  const power = Object.assign(new EventEmitter(), { isOnBatteryPower: () => battery });
  const controller = createKeepAwake({
    platform,
    blocker: {
      start(type) {
        assert.equal(type, 'prevent-app-suspension');
        held.add(++nextId);
        return nextId;
      },
      stop: (id) => held.delete(id),
      isStarted: (id) => held.has(id),
    },
    power,
    watch: (listener) => {
      connections.push(listener);
      report = listener;
      return () => { report = undefined; };
    },
    save: async (mutate) => mutate(settings),
  });
  controller.start(settings);
  return {
    ...controller, held, connections,
    work: (value) => report(value),
    resume: () => power.emit('resume'),
    battery: (value) => { battery = value; power.emit(value ? 'on-battery' : 'on-ac'); },
  };
}

test('old settings keep their meaning and failed changes leave the previous mode active', async () => {
  assert.equal(desktop().status().mode, 'off');
  assert.equal(desktop({ desktopKeepAwakeEnabled: false }).status().mode, 'off');
  const settings = { desktopKeepAwakeEnabled: true };
  const app = desktop(settings);
  assert.deepEqual(app.status(), { supported: true, supportsPowerSource: true, mode: 'always', active: true });
  await assert.rejects(app.set('invalid'));
  await app.set('plugged');
  assert.equal(app.held.size, 0);
  app.battery(false);
  assert.equal(app.held.size, 1);
  Object.freeze(settings);
  await assert.rejects(app.set('off'));
  assert.equal(app.held.size, 1);
  assert.equal(desktop(settings).status().mode, 'plugged');
  app.dispose();
  app.battery(false);
  assert.equal(app.held.size, 0);
});

test('a desktop without power source events still follows local work', async () => {
  const app = desktop({}, 'linux');
  assert.equal(app.status().supportsPowerSource, false);
  await assert.rejects(app.set('plugged'));
  await app.set('working');
  app.work(true);
  assert.equal(app.held.size, 1);
});

test('Windows can hold the blocker from AC power alone', () => {
  const app = desktop({ desktopKeepAwakeMode: 'plugged' }, 'win32');
  assert.equal(app.status().supportsPowerSource, true);
  app.battery(false);
  assert.equal(app.held.size, 1);
  app.battery(true);
  assert.equal(app.held.size, 0);
});

test('switching power sources never interrupts work or stacks blockers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = desktop({ desktopKeepAwakeMode: 'working-or-plugged' });
  app.work(false);
  assert.equal(app.held.size, 0);
  app.battery(false);
  app.work(true);
  app.battery(true);
  assert.deepEqual([...app.held], [1]);
  app.work(false);
  app.battery(false);
  t.mock.timers.tick(5_000);
  assert.deepEqual([...app.held], [1]);
  app.battery(true);
  assert.equal(app.held.size, 0);
  app.battery(false);
  assert.equal(app.held.size, 1);
  await app.set('working');
  assert.equal(app.held.size, 0);
  app.work(true);
  await app.set('off');
  assert.equal(app.held.size, 0);
});

test('a disconnect cannot keep a sleeping laptop blocked indefinitely', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = desktop({ desktopKeepAwakeMode: 'working' });
  app.work(true);
  app.work(null);
  t.mock.timers.tick(15_000);
  app.work(true);
  t.mock.timers.tick(30_000);
  assert.equal(app.held.size, 1);
  app.work(null);
  t.mock.timers.tick(29_999);
  assert.equal(app.held.size, 1);
  app.work(null);
  t.mock.timers.tick(1);
  assert.equal(app.held.size, 0);
  app.work(true);
  app.dispose();
  assert.equal(app.held.size, 0);
  const reported = [];
  const stop = watchLocalWork(() => null, () => '', (value) => reported.push(value));
  stop();
  t.mock.timers.tick(30_000);
  assert.deepEqual(reported, [null]);
});

test('only the last confirmed idle starts release, and new work cancels it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = desktop({ desktopKeepAwakeMode: 'working' });
  app.work(false);
  app.work(true);
  app.work(true); // Another task is still runnable.
  t.mock.timers.tick(5_000);
  assert.equal(app.held.size, 1);
  app.work(false);
  t.mock.timers.tick(4_999);
  assert.equal(app.held.size, 1);
  app.work(true);
  t.mock.timers.tick(1);
  assert.equal(app.held.size, 1);
  app.work(false);
  t.mock.timers.tick(4_000);
  app.work(false);
  app.work(null);
  t.mock.timers.tick(999);
  assert.equal(app.held.size, 1);
  t.mock.timers.tick(1);
  assert.equal(app.held.size, 0);
});

test('resume drops old responses and starts the delay from the fresh idle snapshot', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = desktop({ desktopKeepAwakeMode: 'working' });
  app.work(true);
  app.resume();
  t.mock.timers.tick(10_000);
  app.connections[0](false);
  t.mock.timers.tick(5_000);
  assert.equal(app.held.size, 1);
  app.work(false);
  app.connections[0](true);
  t.mock.timers.tick(4_999);
  assert.equal(app.held.size, 1);
  t.mock.timers.tick(1);
  assert.equal(app.held.size, 0);
});

const helperProcesses = () => {
  const children = [];
  const spawn = (command, args, options) => {
    const child = Object.assign(new EventEmitter(), {
      command,
      args,
      options,
      stdin: new EventEmitter(),
      killed: false,
      kill() {
        this.killed = true;
        this.emit('exit', null);
      },
    });
    children.push(child);
    return child;
  };
  return { children, spawn };
};

test('holds a hidden system-required helper until stopped', () => {
  const { children, spawn } = helperProcesses();
  const warnings = [];
  const blocker = createWindowsStayAwake({ log: { warn: (...args) => warnings.push(args) }, spawn });

  const id = blocker.start('prevent-app-suspension');
  const [helper] = children;
  assert.match(helper.command, /powershell\.exe$/);
  assert.equal(helper.options.windowsHide, true);
  assert.equal(helper.options.stdio[0], 'pipe');
  const script = Buffer.from(helper.args.at(-1), 'base64').toString('utf16le');
  assert.match(script, /SetThreadExecutionState\(0x80000001\)/);
  assert.equal(blocker.isStarted(id), true);

  blocker.stop(id);
  assert.equal(helper.killed, true);
  assert.equal(blocker.isStarted(id), false);
  assert.deepEqual(warnings, []);
});

test('reports inactive and logs when the helper ends on its own', () => {
  const { children, spawn } = helperProcesses();
  const warnings = [];
  const blocker = createWindowsStayAwake({ log: { warn: (...args) => warnings.push(args) }, spawn });

  const failed = blocker.start();
  children[0].emit('exit', 1);
  assert.equal(blocker.isStarted(failed), false);
  assert.equal(warnings.length, 1);

  const next = blocker.start();
  assert.notEqual(next, failed);
  assert.equal(blocker.isStarted(next), true);
  children[0].emit('exit', 1);
  assert.equal(blocker.isStarted(next), true);
});

test('a helper that cannot start leaves the app running and reports inactive', () => {
  const warnings = [];
  const blocker = createWindowsStayAwake({
    log: { warn: (...args) => warnings.push(args) },
    spawn: () => { throw Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' }); },
  });

  const id = blocker.start();
  assert.equal(blocker.isStarted(id), false);
  assert.equal(warnings.length, 1);
  blocker.stop(id);
});
