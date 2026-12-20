import { expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { rankConversationMetadata } from '@/lib/search/conversationSearch';
import { resolveSidebarSearchScope, sidebarSearchMetadata } from './sidebarConversationSearch';

test('a Windows chat known by its raw path is found by ID and by title', () => {
  const session: Session = {
    id: 'ses_0000000000aaWindowsChat01',
    projectID: 'chats',
    directory: String.raw`C:\Users\example\.config\openchamber\chats\2026-10-13\session-1a2b3c4d`,
    title: 'Quarterly Notes',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
  };
  const scope = resolveSidebarSearchScope({
    projects: [], worktrees: new Map(), knownDirectories: new Set([session.directory]), isVSCode: false,
  });
  const metadata = sidebarSearchMetadata({
    sessions: [session], isAdmitted: scope.isAdmitted, owners: new Map(), projects: [], worktrees: new Map(),
  });

  expect(rankConversationMetadata(metadata, session.id).map((match) => match.sessionId)).toEqual([session.id]);
  expect(rankConversationMetadata(metadata, 'Quarterly').map((match) => match.sessionId)).toEqual([session.id]);
});

test("another machine's sessions listed under a project are found by title, archived ones too", () => {
  const checkout = '/nodes/a1b2c3d4e5f6/home/me/app';
  const worktree = '/nodes/a1b2c3d4e5f6/home/me/.wt/fix';
  const session = (id: string, directory: string): Session => ({
    id, projectID: 'oc-app', directory, title: `Login fix ${id}`,
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
  });
  const archived = session('ses_old', worktree);
  archived.time = { ...archived.time, archived: 3 };
  const sessions = [session('ses_root', checkout), session('ses_tree', worktree), archived, session('ses_elsewhere', '/nodes/a1b2c3d4e5f6/srv/other')];
  const scope = resolveSidebarSearchScope({
    projects: [{ id: 'app', normalizedPath: '/Users/me/app' }], worktrees: new Map(), knownDirectories: new Set(), isVSCode: false,
    machineCheckouts: [{ nodeId: 'a1b2c3d4e5f6', directory: checkout, projectDirectory: '/Users/me/app', worktrees: [worktree] }],
  });
  const metadata = sidebarSearchMetadata({ sessions, isAdmitted: scope.isSessionAdmitted, owners: new Map(), projects: [], worktrees: new Map() });

  expect(rankConversationMetadata(metadata, 'Login fix').map((match) => match.sessionId).sort()).toEqual(['ses_old', 'ses_root', 'ses_tree']);

  const hidden = resolveSidebarSearchScope({
    projects: [], worktrees: new Map(), knownDirectories: new Set([checkout, '/Users/me/app']), isVSCode: false, showOtherMachines: false,
  });
  expect(hidden.isSessionAdmitted(checkout, 'ses_root')).toBe(false);
  expect(hidden.isSessionAdmitted('/Users/me/app')).toBe(true);
});
