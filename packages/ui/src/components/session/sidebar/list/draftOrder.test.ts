import { describe, expect, test } from 'bun:test';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { SessionDraft } from '@/stores/useSessionDraftsStore';
import { createDraftOrderSelector } from './draftOrder';

const draft = (id: string, updatedAt: number, extra: Partial<SessionDraft> = {}): SessionDraft => ({
  id, directory: '/repo', projectId: 'project', text: '', mentions: [], attachments: [], createdAt: 1, updatedAt, ...extra,
});

describe('drafts in the sidebar order', () => {
  test('typing keeps the list, a change of place or order replaces it', () => {
    const select = createDraftOrderSelector();
    const read = (...drafts: SessionDraft[]) => select({ drafts, runtimeKey: getRuntimeKey() });
    const first = read(draft('old', 1), draft('new', 2));
    expect(first.map(({ id }) => id)).toEqual(['new', 'old']);
    expect(read(draft('old', 1), draft('new', 3, { text: 'typed' }))).toBe(first);
    const reordered = read(draft('old', 4), draft('new', 3));
    expect(reordered.map(({ id }) => id)).toEqual(['old', 'new']);
    expect(read(draft('old', 4, { directory: '/other' }), draft('new', 3))[0]?.directory).toBe('/other');
    expect(read(draft('new', 3))).toHaveLength(1);
    expect(select({ drafts: [draft('new', 3)], runtimeKey: 'another server' })).toHaveLength(0);
  });
});
