import { expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import type { DirectoryOwner } from '@/components/session/sidebar/sessions/sessionOwnership';
import { createArchiveBucketCounter } from './bucketCounts';

const SPACE = '/data/spaces/archive/a1b2c3d4e5f6';
const BUCKETS = [
  { key: '/repo', kind: 'project' },
  { key: '/repo/nested', kind: 'project' },
  { key: SPACE, kind: 'space' },
  { key: 'other', kind: 'other' },
] as const;
const SPACES = new Map([[SPACE, {}]]);

/** Counts how often a session's folder is read, which is what a scan over all sessions costs. */
const setup = () => {
  const reads = { count: 0 };
  const session = (id: string, directory: string): Session => ({
    id, title: id, projectID: 'project', cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1, archived: 2 },
    get directory() { reads.count += 1; return directory; },
  });
  const owner: DirectoryOwner = { projectId: 'repo', projectRoot: '/repo', scopeDirectory: '/gone/worktree', kind: 'worktree' };
  const count = createArchiveBucketCounter({
    ownership: { bySessionId: new Map([['ses_gone', owner]]) },
    ownershipCandidates: [session('ses_gone', '/gone/worktree'), session('ses_space', SPACE), session('ses_chat', '/chats/one')],
    projects: [{ path: '/repo' }, { path: '/repo/nested' }],
    topologyWorktrees: [
      { path: '/worktrees/feature', projectRoot: '/repo' },
      { path: '/worktrees/shared', projectRoot: '/repo' },
      { path: '/worktrees/shared', projectRoot: '/repo/nested' },
    ],
  });
  return { count, reads };
};

test('matches land in their project, deleted space or Other', () => {
  const { count } = setup();
  const counts = new Map([
    ['/repo', 1], ['/repo/packages/ui', 2], ['/worktrees/feature', 4], ['/gone/worktree', 8],
    ['/repo/nested/src', 16], ['/worktrees/shared', 32],
    [SPACE, 64],
    ['/chats/one', 128], ['/repository', 256],
  ]);
  expect(count({ buckets: BUCKETS, counts, spaceArchives: SPACES })).toEqual(new Map([
    ['/repo', 15], ['/repo/nested', 48], [SPACE, 64], ['other', 384],
  ]));
});

test('unavailable totals stay unknown, while an empty answer is zero without scanning the sessions', () => {
  const { count, reads } = setup();
  expect(count({ buckets: BUCKETS, counts: null, spaceArchives: SPACES })).toBeNull();
  expect(count({ buckets: BUCKETS, counts: new Map(), spaceArchives: SPACES })).toEqual(new Map());
  expect(count({ buckets: [], counts: new Map([['/repo', 1]]), spaceArchives: SPACES })).toEqual(new Map());
  expect(reads.count).toBe(0);
});

test('a new count map does not scan the sessions again', () => {
  const { count, reads } = setup();
  count({ buckets: BUCKETS, counts: new Map([['/repo', 1]]), spaceArchives: SPACES });
  const afterFirst = reads.count;
  expect(afterFirst).toBeGreaterThan(0);
  expect(count({ buckets: BUCKETS, counts: new Map([['/gone/worktree', 3]]), spaceArchives: SPACES })).toEqual(new Map([['/repo', 3]]));
  expect(reads.count).toBe(afterFirst);
});
