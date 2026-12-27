import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { attachMacVibrancy, backdropStrips } from './mac-vibrancy.mjs';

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

test('turning transparency off live puts an opaque colour behind the page', () => {
  const calls = [];
  const win = Object.assign(new EventEmitter(), {
    webContents: Object.assign(new EventEmitter(), { ipc: new EventEmitter() }),
    isDestroyed: () => false,
    setVibrancy: (material) => calls.push(['vibrancy', material]),
    setBackgroundColor: (color) => calls.push(['color', color]),
  });
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' });
  try {
    const apply = attachMacVibrancy(win, '/nowhere', () => true, console, true, () => '#151313');
    apply(false);
    assert.deepEqual(calls, [['color', '#151313'], ['vibrancy', null]]);
    apply(true);
    assert.deepEqual(calls.slice(2), [['color', '#00000000'], ['vibrancy', 'sidebar']]);
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
});
