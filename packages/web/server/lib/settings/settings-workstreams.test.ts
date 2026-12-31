import { describe, expect, it } from 'vitest';
import { sanitizeWorkstreams } from './settings-workstreams.js';

describe('sanitizeWorkstreams', () => {
  it('keeps valid workstreams, trims names and removes duplicate ids and invalid entries', () => {
    expect(sanitizeWorkstreams([
      { id: 'w1', name: '  Release  ', archivedAt: 42 },
      { id: 'w1', name: 'Duplicate' },
      { id: '', name: 'Missing id' },
      { id: 'w2', name: '' },
      { id: 'w2', name: 'Checkout' },
      { id: 'w3', name: 'x'.repeat(100), archivedAt: 'bad' },
    ])).toEqual([
      { id: 'w1', name: 'Release', archivedAt: 42 },
      { id: 'w2', name: 'Checkout' },
      { id: 'w3', name: 'x'.repeat(60) },
    ]);
  });
});
