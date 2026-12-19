import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachWindowsAcrylic } from './windows-acrylic.mjs';

const fakeWindow = () => {
  const calls = [];
  let destroyed = false;
  return {
    calls,
    destroy: () => { destroyed = true; },
    isDestroyed: () => destroyed,
    setBackgroundMaterial: (material) => calls.push(['material', material]),
    setBackgroundColor: (color) => calls.push(['color', color]),
  };
};

test('toggles the single window between Acrylic and none', () => {
  const win = fakeWindow();
  const apply = attachWindowsAcrylic(win, true);
  apply(true);
  assert.deepEqual(win.calls, []);
  apply(false);
  assert.deepEqual(win.calls, [['material', 'none']]);
  apply(false);
  assert.deepEqual(win.calls, [['material', 'none']]);
  apply(true);
  assert.deepEqual(win.calls, [
    ['material', 'none'],
    ['material', 'acrylic'],
    ['color', '#00000000'],
  ]);
});

test('ignores transparency toggles after the window is destroyed', () => {
  const win = fakeWindow();
  const apply = attachWindowsAcrylic(win, true);
  win.destroy();
  apply(false);
  assert.deepEqual(win.calls, []);
});
