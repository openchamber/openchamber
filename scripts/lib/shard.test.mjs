import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseShard, splitByWeight } from './shard.mjs';

test('every item lands in exactly one part, in its original order', () => {
  const items = Array.from({ length: 101 }, (_, index) => index);
  const parts = splitByWeight(items, 7, (item) => (item * 37) % 11);
  assert.deepEqual(parts.flat().sort((a, b) => a - b), items);
  for (const part of parts) assert.deepEqual(part, [...part].sort((a, b) => a - b));
  assert.deepEqual(splitByWeight(items, 7, (item) => (item * 37) % 11), parts);
});

test('a heavy item gets a part of its own instead of a share of the rest', () => {
  assert.deepEqual(splitByWeight(['a', 'heavy', 'b', 'c'], 2, (item) => (item === 'heavy' ? 10 : 1)), [['heavy'], ['a', 'b', 'c']]);
});

test('more parts than items leaves parts empty', () => {
  assert.deepEqual(splitByWeight(['a'], 3), [['a'], [], []]);
});

test('a shard outside its range is refused', () => {
  assert.deepEqual(parseShard('2/4'), { part: 2, parts: 4 });
  for (const shard of ['0/4', '5/4', '2', 'a/b', undefined]) assert.throws(() => parseShard(shard), /--shard takes/);
});
