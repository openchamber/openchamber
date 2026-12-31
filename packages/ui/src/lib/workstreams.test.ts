import { describe, expect, test } from 'bun:test';
import type { Metadata, Session } from '@/lib/opencode/model';
import {
  createWorkstreamId,
  getSessionWorkstreamId,
  resolveWorkstreamId,
  withSessionWorkstream,
  WORKSTREAMS_MAX,
  workstreamsSchema,
} from './workstreams';

const session = (metadata?: Metadata): Session => ({
  id: 'ses_1', title: 'One', directory: '/repo', projectID: 'p1', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...(metadata ? { metadata } : {}),
});

describe('workstreams', () => {
  test('parse stored workstreams, trimming names and dropping duplicate ids and invalid entries', () => {
    expect(workstreamsSchema.parse([
      { id: 'w1', name: '  Release  ', archivedAt: 42 },
      { id: 'w1', name: 'Duplicate' },
      { id: '', name: 'Missing id' },
      { id: 'w2', name: '' },
      { id: 'w2', name: 'Checkout', archivedAt: 'bad' },
    ])).toEqual([{ id: 'w1', name: 'Release', archivedAt: 42 }, { id: 'w2', name: 'Checkout' }]);
    expect(workstreamsSchema.parse(Array.from({ length: WORKSTREAMS_MAX + 5 }, (_, index) => ({ id: `w${index}`, name: `Work ${index}` })))).toHaveLength(WORKSTREAMS_MAX);
  });

  test('store one workstream id in session metadata and clear it without touching siblings', () => {
    const base: Metadata = { openchamber: { pinned: { at: 1 }, work: { state: 'open' } } };
    const assigned = withSessionWorkstream(base, 'w1');
    expect(assigned).toEqual({ openchamber: { pinned: { at: 1 }, work: { state: 'open' }, workstream: { id: 'w1' } } });
    expect(getSessionWorkstreamId(session(assigned))).toBe('w1');
    expect(withSessionWorkstream(assigned, 'w1')).toBe(assigned);
    expect(withSessionWorkstream(assigned, 'w2')).toEqual({ openchamber: { pinned: { at: 1 }, work: { state: 'open' }, workstream: { id: 'w2' } } });
    expect(withSessionWorkstream(assigned, null)).toEqual(base);
    expect(getSessionWorkstreamId(session(withSessionWorkstream(assigned, null)))).toBeNull();
  });

  test('ignore malformed metadata and deleted workstream definitions', () => {
    expect(getSessionWorkstreamId(session({ openchamber: { workstream: { id: '   ' } } }))).toBeNull();
    expect(getSessionWorkstreamId(null)).toBeNull();
    const workstreams = [{ id: 'w1', name: 'Release' }];
    expect(resolveWorkstreamId(workstreams, 'w1')).toBe('w1');
    expect(resolveWorkstreamId(workstreams, 'gone')).toBeNull();
    expect(resolveWorkstreamId(workstreams, null)).toBeNull();
    expect(/^w[0-9a-z]+$/.test(createWorkstreamId())).toBe(true);
  });
});
