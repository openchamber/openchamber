import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatBacking } from './windows-acrylic.mjs';

test('keeps the backing inside the rounded card on a scaled secondary display', () => {
  const bounds = { x: -1600, y: 25, width: 1250, height: 1000 };
  const card = chatBacking([1000, 800, 8.5, 48, 790.5, 792, 12], bounds, 1.25);
  assert.deepEqual(card, { x: -1588, y: 100, width: 975, height: 900 });
});

test('falls back for stale, invalid or small chat bounds', () => {
  const bounds = { x: 0, y: 0, width: 1200, height: 800 };
  for (const layout of [
    [1200, 800],
    [1000, 800, 0, 0, 1000, 800, 12],
    [1200, 800, -1, 0, 1100, 790, 12],
    [1200, 800, 0, 0, 1201, 790, 12],
    [1200, 800, 0, 0, 1100, 790, NaN],
    [1200, 800, 0, 0, 600, 790, 12],
  ]) assert.equal(chatBacking(layout, bounds, 1), null);
});
