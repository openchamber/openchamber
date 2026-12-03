import { expect, test } from 'bun:test';
import { createBackgroundWindowClose } from './background-window-close.mjs';

test('closing flushes the renderer once and keeps the app alive before destroying the window', async () => {
  const calls = [];
  const close = createBackgroundWindowClose({
    flushTimeoutMs: 500,
    persistGeometry: () => calls.push('geometry'),
    restoreNormalBounds: () => calls.push('bounds'),
  });
  let finishFlush;
  let finishDestroy;
  const destroyed = new Promise((resolve) => { finishDestroy = resolve; });
  const window = {
    isDestroyed: () => false,
    destroy() {
      expect(close.keepsApp()).toBe(true);
      calls.push('destroy');
      finishDestroy();
    },
    webContents: {
      executeJavaScript: () => new Promise((resolve) => { finishFlush = resolve; }),
      session: { flushStorageData: () => calls.push('storage') },
    },
  };
  const event = { preventDefault: () => calls.push('prevent') };
  close.close(event, window);
  close.close(event, window);
  expect(calls).toEqual(['prevent', 'bounds', 'geometry', 'prevent']);
  finishFlush();
  await destroyed;
  expect(calls.slice(-2)).toEqual(['storage', 'destroy']);
  close.openedMainWindow();
  expect(close.keepsApp()).toBe(false);
});
