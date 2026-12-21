import { expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { goneFolderArchivedIds } from './goneFolderArchive';

const GONE = '/work/.wt/gone';
const MACHINE_GONE = '/nodes/a1b2c3d4e5f6/srv/.wt/gone';
const session = (id: string, directory: string, extra: Partial<Session> = {}): Session => ({
  id, directory, projectID: 'oc-app', title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
  ...extra,
});
const NONE: ReadonlySet<string> = new Set();

test('a session whose folder is gone is shown in Archived, unless the person placed it or it runs', () => {
  const sessions = [
    session('plain', GONE),
    session('on-machine', MACHINE_GONE),
    session('live', '/work/app'),
    session('really-archived', GONE, { time: { created: 1, updated: 1, archived: 2 } }),
    session('child', GONE, { parentID: 'plain' }),
    session('tracked', GONE, { metadata: { openchamber: { work: { state: 'open' } } } }),
    session('pinned', GONE, { metadata: { openchamber: { pinned: { at: 1 } } } }),
    session('filed', GONE),
    session('running', GONE),
    session('worktree-filed', '/work/.wt/filed'),
  ];
  // A folder that held the worktree, not the session, keeps nothing once the worktree is gone.
  const placed = { pinnedIds: NONE, filed: new Set(['filed', 'worktree:/work/.wt/filed']), busyIds: new Set(['running']) };

  expect([...goneFolderArchivedIds(sessions, new Set([GONE, MACHINE_GONE, '/work/.wt/filed']), placed)].sort()).toEqual(['on-machine', 'plain', 'worktree-filed']);
  // Placement follows the folder: once it is back, nothing is in Archived.
  expect(goneFolderArchivedIds(sessions, new Set(), placed).size).toBe(0);
});
