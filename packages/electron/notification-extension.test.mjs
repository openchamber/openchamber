import assert from 'node:assert/strict';
import test from 'node:test';

import { createDesktopTargetClicks } from './notification-extension.mjs';

test('desktop extension clicks open the main window on cold start, queue pending click with TTL, and route remote host clicks', async () => {
  let now = 1_000;
  let main = null;
  const emitted = [];
  const hostOpened = [];
  let openedMain = 0;

  const clicks = createDesktopTargetClicks({
    app: { focus: () => {} },
    getMainWindow: () => main,
    showWindow: () => {},
    emitToWindow: (_win, event) => emitted.push(event),
    openMainWindow: async () => { openedMain += 1; main = { id: 1, isDestroyed: () => false, isMinimized: () => false, restore: () => {}, focus: () => {} }; },
    openHostWindow: async (host, route) => { hostOpened.push({ host: host.id, route }); },
    hostRoutingContext: () => ({ hosts: [{ id: 'srv', url: 'https://srv.example' }], localUrl: 'http://127.0.0.1:3000', localClientToken: 't' }),
    log: { warn: () => {} },
    now: () => now,
  });

  assert.equal(clicks.isImmediateLink('extension'), true);
  assert.equal(clicks.isImmediateLink('workflow-run'), true);
  assert.equal(clicks.isImmediateLink('session'), false);

  // Cold start: dispatches extension link, opens main window, renderer takes pending click.
  assert.equal(clicks.dispatchLink({ type: 'extension', value: 'codex-forecast', raw: 'openchamber://extension/codex-forecast?host=srv' }), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(openedMain, 1);
  assert.deepEqual(clicks.extension.take(main), { guestId: 'codex-forecast', runtimeKey: 'host:srv' });
  assert.equal(clicks.extension.take(main), null);

  // Hot click emits openchamber:extension-waiting and expires after 60s.
  clicks.dispatchLink({ type: 'extension', value: 'codex-forecast', raw: 'openchamber://extension/codex-forecast' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(emitted, ['openchamber:extension-waiting']);
  now += 61_000;
  assert.equal(clicks.extension.take(main), null);

  // Remote host routing opens the host window on the extension route.
  assert.deepEqual(await clicks.extension.openInHostWindow({ runtimeKey: 'host:srv', guestId: 'codex-forecast' }), { opened: true });
  assert.deepEqual(hostOpened, [{ host: 'srv', route: { extension: { guestId: 'codex-forecast' } } }]);
  assert.deepEqual(await clicks.extension.openInHostWindow({ runtimeKey: 'host:srv', guestId: 'NotKebab' }), { opened: false });
});
