import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { collectWorkstreamSessionRefs } from './workstreamSessions';

const session = (id: string, directory: string, workstreamId?: string, extra?: Partial<Session>): Session => ({
  id, title: id, directory, projectID: 'p1', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...(workstreamId ? { metadata: { openchamber: { workstream: { id: workstreamId } } } } : {}),
  ...extra,
});

describe('collectWorkstreamSessionRefs', () => {
  test('groups top-level sessions from different projects and ignores children, archived, stale and removed sessions', () => {
    const refs = collectWorkstreamSessionRefs({
      sessions: [
        session('a', '/project-a', 'w1'),
        session('b', '/chat', 'w1'),
        session('child', '/project-a', 'w1', { parentID: 'a' }),
        session('archived', '/project-a', 'w1', { time: { created: 1, updated: 1, archived: 2 } }),
        session('gone', '/project-a', 'w1'),
        session('deleted-workstream', '/project-a', 'gone'),
        session('unassigned', '/project-a'),
        session('other', '/project-b', 'w2'),
      ],
      workstreamIds: new Set(['w1', 'w2']),
      projectIdOf: (id) => (id === 'b' || id === 'other' ? 'p2' : 'p1'),
      isChat: (directory) => directory === '/chat',
      goneArchivedIds: new Set(['gone']),
    });
    expect(refs.get('w1')).toEqual([
      { kind: 'session', key: 'session:a', projectId: 'p1', rootSessionId: 'a' },
      { kind: 'session', key: 'session:b', projectId: null, rootSessionId: 'b', chat: true },
    ]);
    expect(refs.get('w2')).toEqual([{ kind: 'session', key: 'session:other', projectId: 'p2', rootSessionId: 'other' }]);
  });
});
