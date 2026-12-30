import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createNativeNotifier, createPermissionRequest, notifierLine, requestPermissionWhilePresent } from './notifier.mjs';

test('a notification for a session opens that session when clicked', () => {
  const line = notifierLine({ title: ' Agent finished ', body: 'Release notes are ready', sessionId: 'ses_a/b' });
  assert.ok(line.endsWith('\n'));
  assert.deepEqual(JSON.parse(line), { title: 'Agent finished', body: 'Release notes are ready', url: 'openchamber://session/ses_a%2Fb?host=local', tag: 'ses_a/b', id: null, thread: 'ses_a/b', sound: null, silent: false });
});

test('a silent payload reaches the helper as silent and keeps no sound', () => {
  assert.deepEqual(JSON.parse(notifierLine({ title: 'Quiet', silent: true })), { title: 'Quiet', body: '', url: null, tag: null, id: null, thread: null, sound: null, silent: true });
});

test('a question of a run without a session opens that run in its folder when clicked', () => {
  assert.equal(JSON.parse(notifierLine({ title: 'Input needed', workflowRunId: 'wf_1', directory: '/work/app' })).url, 'openchamber://workflow-run/wf_1?dir=%2Fwork%2Fapp&host=local');
});

test('an extension notification opens that extension on the local host and rejects invalid ids', () => {
  assert.equal(JSON.parse(notifierLine({ title: 'Codex Forecast: Reset soon', guestId: 'codex-forecast' })).url, 'openchamber://extension/codex-forecast?host=local');
  assert.equal(JSON.parse(notifierLine({ title: 'Invalid', guestId: 'NotKebab' })).url, null);
});

test('a notification without a session or title still has a title and opens nothing', () => {
  assert.deepEqual(JSON.parse(notifierLine({ body: 'Update ready', tag: 'update' })), { title: 'OpenChamber', body: 'Update ready', url: null, tag: 'update', id: null, thread: 'update', sound: null, silent: false });
});

test('a helper that cannot start is tried again for the next notification', { skip: process.platform === 'win32' }, async () => {
  const { default: fs } = await import('node:fs');
  const { default: os } = await import('node:os');
  const { default: path } = await import('node:path');
  const { createNativeNotifier } = await import('./notifier.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-notifier-'));
  const binary = path.join(dir, 'openchamber-notifier');
  fs.writeFileSync(binary, 'not a program', { mode: 0o600 });
  const failures = [];
  let failed = () => {};
  const notifier = createNativeNotifier({ binary, appId: 'OpenChamber', platform: 'linux', log: { warn: (...args) => { failures.push(args); failed(); } } });
  try {
    for (const attempt of [1, 2]) {
      const seen = new Promise((resolve) => { failed = resolve; });
      notifier.show({ title: `Attempt ${attempt}` });
      await seen;
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(failures.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the app\'s own notification keeps its id and click link, and groups under its session', () => {
  assert.deepEqual(JSON.parse(notifierLine({ title: 'Done', sessionId: 'ses_1', tag: 'ses_1:done', id: 'n-1', url: 'openchamber://notification/n-1' })), {
    title: 'Done', body: '', url: 'openchamber://notification/n-1', tag: 'ses_1:done', id: 'n-1', thread: 'ses_1', sound: null, silent: false,
  });
});

test('a macOS helper that throws while starting does not stop later notifications', async () => {
  const warnings = [];
  const second = Promise.withResolvers();
  let starts = 0;
  const notifier = createNativeNotifier({
    binary: '/helper', appId: 'OpenChamber', platform: 'darwin', exists: () => true, log: { warn: (...args) => warnings.push(args) },
    spawnProcess: () => {
      starts += 1;
      if (starts === 1) throw new Error('spawn EMFILE');
      second.resolve();
      return Object.assign(new EventEmitter(), { stdin: new PassThrough(), stderr: new PassThrough() });
    },
  });
  notifier.show({ title: 'First' });
  notifier.show({ title: 'Second' });
  await second.promise;
  assert.deepEqual(warnings, [['[service] the notifier could not start:', 'spawn EMFILE']]);
});

test('the macOS helper runs one at a time, so clearing a session never races a notification posted before or after it', async () => {
  const runs = [];
  const fakeChild = (args) => {
    const run = { args, input: '', previousClosed: runs.every((earlier) => earlier.closed) };
    runs.push(run);
    const quiet = { on: () => quiet, once: () => quiet };
    const closers = [];
    const child = { on: () => child, once: (event, listener) => { if (event === 'close') closers.push(listener); return child; } };
    return { ...child, stderr: quiet, stdin: { ...quiet, end: (text) => { run.input += text; queueMicrotask(() => { run.closed = true; for (const close of closers) close(); }); } } };
  };
  const notifier = createNativeNotifier({ binary: '/helper', appId: '', platform: 'darwin', log: { warn: () => {} }, exists: () => true, spawnProcess: (_binary, args) => fakeChild(args) });
  assert.equal(notifier.removeSessions([]), false);
  notifier.show({ title: 'Before', sessionId: 'ses_1' });
  assert.equal(notifier.removeSessions(['ses_1', 'ses_2']), true);
  notifier.show({ title: 'After', sessionId: 'ses_1' });
  await notifier.settled();
  assert.deepEqual(runs.map((run) => run.args[0]), ['--post', '--remove', '--post']);
  assert.ok(runs.every((run) => run.previousClosed));
  assert.equal(runs[1].input, 'ses_1\nses_2\n');
});

test('a pull request notification shown without the app links by an id the server keeps, not by its address', () => {
  const line = JSON.parse(notifierLine({ title: 'PR merged', itemUrl: 'https://github.com/o/r/pull/1', clickId: 'c-1' }));
  assert.equal(line.url, 'openchamber://notification/c-1');
  assert.ok(!JSON.stringify(line).includes('github.com'));
});

test('a reply notification shown without the app opens its session at that message', () => {
  assert.equal(JSON.parse(notifierLine({ title: 'Reply', sessionId: 'ses_1', messageId: 'msg 9' })).url, 'openchamber://session/ses_1?host=local&message=msg%209');
});

test('asking for notification permission reports what macOS answered, and an unreadable answer as unknown', { skip: process.platform === 'win32' }, async (t) => {
  const { default: fs } = await import('node:fs');
  const { default: os } = await import('node:os');
  const { default: path } = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-notifier-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const helper = (output) => {
    const binary = path.join(dir, `helper-${output.replace(/\W/g, '') || 'empty'}`);
    fs.writeFileSync(binary, `#!/bin/sh\n[ "$1" = --authorize ] || exit 9\necho 'permission request failed' >&2\nprintf '%s\\n' '${output}'\n`, { mode: 0o755 });
    return binary;
  };
  const warnings = [];
  const ask = (binary, platform = 'darwin') => createNativeNotifier({ binary, appId: '', platform, log: { warn: (...args) => warnings.push(args.join(' ')) } }).authorize();
  assert.equal(await ask(helper('authorized')), 'authorized');
  assert.equal(await ask(helper('denied')), 'denied');
  assert.equal(await ask(helper('unavailable')), 'unavailable');
  assert.equal(await ask(helper('something else')), null);
  assert.equal(await ask(helper('authorized'), 'linux'), null);
  assert.equal(await ask(path.join(dir, 'missing')), null);
  assert.ok(warnings.some((line) => line.includes('[notifier] permission request failed')));
});

test('permission is asked on window focus while notifications are on, until macOS has answered', async () => {
  const answers = ['unknown-first', 'denied'];
  let asked = 0;
  let enabled = false;
  const warnings = [];
  const notifier = { available: true, authorize: async () => { asked += 1; const answer = answers.shift(); return answer === 'unknown-first' ? null : answer; } };
  const request = createPermissionRequest({ notifier, isEnabled: () => enabled, log: { warn: (line) => warnings.push(line) } });
  assert.equal(await request(), null);
  assert.equal(asked, 0);
  enabled = true;
  const first = request();
  assert.equal(request(), first);
  assert.equal(await first, null);
  assert.equal(await request(), 'denied');
  assert.equal(await request(), null);
  assert.equal(asked, 2);
  assert.ok(warnings[0].includes('unknown') && warnings[1].includes('denied'));
});

test('permission is asked for a window already focused when main loads, on focus and blur, and on quit', () => {
  const listeners = new Map();
  const app = { on: (event, listener) => listeners.set(event, listener) };
  let asked = 0;
  requestPermissionWhilePresent({ app, focusedWindow: () => ({}), request: () => { asked += 1; } });
  assert.equal(asked, 1);
  assert.deepEqual([...listeners.keys()], ['browser-window-focus', 'browser-window-blur', 'before-quit']);
  for (const listener of listeners.values()) listener();
  assert.equal(asked, 4);
  requestPermissionWhilePresent({ app, focusedWindow: () => null, request: () => { asked += 1; } });
  assert.equal(asked, 4);
});

const linuxHelper = ({ onClick = null, unread = 0, exists = true } = {}) => {
  const warnings = [];
  const starts = [];
  const spawnProcess = (_binary, args) => {
    const child = Object.assign(new EventEmitter(), { args, lines: [], stdout: new PassThrough(), stderr: new PassThrough() });
    child.stdin = Object.assign(new EventEmitter(), { writableLength: unread, write: (line) => { child.lines.push(JSON.parse(line)); return true; } });
    starts.push(child);
    return child;
  };
  const notifier = createNativeNotifier({ binary: '/helper', appId: 'OpenChamber', platform: 'linux', log: { warn: (line) => warnings.push(line) }, exists: () => exists, spawnProcess, onClick });
  return { notifier, starts, warnings };
};

test('a click on a Linux notification of the running app comes back to that app, whole links only', async () => {
  const clicked = [];
  const { notifier, starts } = linuxHelper({ onClick: (url) => clicked.push(url) });
  notifier.show({ title: 'Done', id: 'n-1', url: 'openchamber://notification/n-1?session=ses_1' });
  assert.deepEqual(starts[0].args, ['OpenChamber', '--report-clicks']);
  starts[0].stdout.write('openchamber://notification/n-1?ses');
  starts[0].stdout.end('sion=ses_1\nopenchamber://workflow-run/wf_1?dir=%2Fwork\n');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(clicked, ['openchamber://notification/n-1?session=ses_1', 'openchamber://workflow-run/wf_1?dir=%2Fwork']);
});

test('two Linux alerts with one tag stay separate in the running app and replace each other without it', () => {
  const tags = (onClick) => {
    const { notifier, starts } = linuxHelper({ onClick });
    for (const id of ['n-1', 'n-2']) notifier.show({ title: 'Done', sessionId: 'ses_1', tag: 'ready-ses_1', id });
    assert.equal(starts.length, 1);
    return starts[0].lines.map((line) => line.tag);
  };
  assert.deepEqual(tags(() => {}), ['n-1', 'n-2']);
  assert.deepEqual(tags(null), ['ready-ses_1', 'ready-ses_1']);
});

test('a missing Linux helper shows nothing and says once how to build it', () => {
  const { notifier, starts, warnings } = linuxHelper({ exists: false });
  assert.equal(notifier.show({ title: 'One' }), false);
  assert.equal(notifier.show({ title: 'Two' }), false);
  assert.equal(starts.length, 0);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes('build:notifier'));
});

test('a Linux helper that stopped reading gets no further notifications', () => {
  const { notifier, starts, warnings } = linuxHelper({ unread: 300 * 1024 });
  assert.equal(notifier.show({ title: 'One' }), false);
  assert.deepEqual(starts[0].lines, []);
  assert.equal(warnings.length, 1);
});
