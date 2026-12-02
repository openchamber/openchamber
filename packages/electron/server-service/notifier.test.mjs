import assert from 'node:assert/strict';
import test from 'node:test';
import { notifierLine } from './notifier.mjs';

test('a notification for a session opens that session when clicked', () => {
  const line = notifierLine({ title: ' Agent finished ', body: 'Release notes are ready', sessionId: 'ses_a/b' });
  assert.ok(line.endsWith('\n'));
  assert.deepEqual(JSON.parse(line), { title: 'Agent finished', body: 'Release notes are ready', url: 'openchamber://session/ses_a%2Fb', tag: 'ses_a/b' });
});

test('a notification without a session or title still has a title and opens nothing', () => {
  assert.deepEqual(JSON.parse(notifierLine({ body: 'Update ready', tag: 'update' })), { title: 'OpenChamber', body: 'Update ready', url: null, tag: 'update' });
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
