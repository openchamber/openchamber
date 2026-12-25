import { describe, expect, test } from 'bun:test';

import { nodeCompression } from './node-compression.ts';
import { fflateCompression } from './fflate-compression.ts';
import { runVectors } from './vector-runner.ts';

describe('account-core vectors', () => {
  test('every vector passes with node zlib', async () => {
    const results = await runVectors(nodeCompression);
    expect(results.filter((result) => !result.ok)).toEqual([]);
    expect(results.length).toBeGreaterThan(100);
  }, 120_000);

  // Only the envelopes compress anything; the other suites ran above.
  test('every envelope passes with fflate, as in the app', async () => {
    const results = await runVectors(fflateCompression, 'envelope');
    expect(results.length).toBeGreaterThan(0);
    expect(results.filter((result) => !result.ok)).toEqual([]);
  }, 120_000);
});
