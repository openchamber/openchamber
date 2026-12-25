import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { backdropStrips, createMacVibrancy } from './mac-vibrancy.mjs';

const createWindow = ({ fullscreen = false } = {}) => {
  const calls = [];
  const updates = [];
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: {},
    ipc: new EventEmitter(),
    getZoomFactor: () => 1,
    isDestroyed: () => false,
  });
  let isFullScreen = fullscreen;
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    isFullScreen: () => isFullScreen,
    getContentSize: () => [800, 600],
    getNativeWindowHandle: () => Buffer.alloc(8),
    setVibrancy: value => calls.push(['vibrancy', value]),
    setBackgroundColor: value => calls.push(['background', value]),
  });
  const update = (handle, strips) => {
    updates.push([...strips]);
    return true;
  };
  createMacVibrancy(window, () => update, () => true, { warn() {} });
  const sendLayout = () => contents.ipc.emit(
    'openchamber:backdrop-layout',
    { senderFrame: contents.mainFrame },
    [800, 600, 200, 0, 800, 600, 0],
  );
  return { window, calls, updates, sendLayout, setFullScreen: value => { isFullScreen = value; } };
};

test('backs the gutters and rounded corners but skips opaque chat, side and bottom interiors', () => {
  const strips = backdropStrips([
    1200, 800,
    280, 40, 800, 500, 12,
    808, 40, 1154, 792, 12,
    280, 508, 800, 792, 12,
  ], [1200, 800], 1);
  const coverage = (x, y) => {
    let hits = 0;
    for (let i = 0; i < strips.length; i += 4) {
      const [left, top, width, height] = strips.slice(i, i + 4);
      if (x >= left && x < left + width && y >= top && y < top + height) hits++;
    }
    return hits;
  };
  for (const [x, y] of [[15, 350], [281, 41], [803, 504], [803, 720], [722, 504], [1153, 790], [1199, 301]]) {
    assert.equal(coverage(x, y), 1);
  }
  for (const x of [400, 980]) {
    for (const y of [300, 670]) assert.equal(coverage(x, y), 0);
  }
});

test('fractional zoom rounds the opaque area inward and rejects geometry from before a resize', () => {
  const layout = [800, 600, 40.5, 30, 610.5, 592, 12];
  const strips = backdropStrips(layout, [1000, 750], 1.25);
  assert.equal(strips[2], 51);
  assert.equal(strips.at(-4), 763);
  assert.equal(backdropStrips(layout, [1040, 750], 1.25), null);
  assert.equal(backdropStrips([800, 600, NaN, 0, 10, 10, 2], [800, 600], 1), null);
});

test('fullscreen installs the strip backdrop instead of keeping the full-window effect', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, updates, sendLayout } = createWindow({ fullscreen: true });
  sendLayout();
  t.mock.timers.tick(100);
  assert.deepEqual(updates, [[0, 0, 200, 600]]);
  assert.deepEqual(calls, [['vibrancy', null]]);
});

test('entering fullscreen rebuilds strips after the transition reset', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { window, calls, updates, sendLayout, setFullScreen } = createWindow();
  sendLayout();
  t.mock.timers.tick(100);
  setFullScreen(true);
  window.emit('enter-full-screen');
  assert.deepEqual(updates, [[0, 0, 200, 600], []]);
  assert.deepEqual(calls, [['vibrancy', null], ['vibrancy', 'sidebar']]);
  t.mock.timers.tick(100);
  assert.deepEqual(updates, [[0, 0, 200, 600], [], [0, 0, 200, 600]]);
  assert.deepEqual(calls, [['vibrancy', null], ['vibrancy', 'sidebar'], ['vibrancy', null]]);
});
