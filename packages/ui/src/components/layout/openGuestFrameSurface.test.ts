import { afterEach, expect, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import type { Session } from '@/lib/opencode/model';

import { useGuestItemStore } from '@/lib/guests/item-store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { ChildStoreManager } from '@/sync/child-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { openGuestFrameSurface } from './openGuestFrameSurface';

// A destination opens only when the calling frame shows the directory the
// user sees. That check reads the visible directory imperatively, so it must
// agree with what the chat shows for the open session, or a frame in the
// session's own worktree is refused as "outside the current view".

const guest: InstalledGuest = {
  id: 'repro', name: 'Repro', icon: 'window', entry: 'panel/index.html', source: 'path',
  capabilities: { requested: [], granted: [] },
};
const item = { kind: 'link', identifier: 'DEMO-1' } as const;
const sdk = OpenCode.make({ baseUrl: 'http://localhost' });

const session = (directory: string, updated: number): Session => ({
  id: 'ses_open', projectID: 'prj_1', title: 'Open', directory, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated },
});

const previousSessionUI = useSessionUIStore.getState();
const previousDirectory = useDirectoryStore.getState().currentDirectory;

afterEach(() => {
  useGuestItemStore.getState().pendingItemByGuest[guest.id]?.finish?.('failed');
  setSyncRefs(sdk, new ChildStoreManager(), '');
  useSessionUIStore.setState({
    currentSessionId: previousSessionUI.currentSessionId,
    currentSessionDirectory: previousSessionUI.currentSessionDirectory,
  });
  useDirectoryStore.setState({ currentDirectory: previousDirectory });
});

test('a session in a worktree, not yet loaded into any store, opens destinations from its worktree', () => {
  setSyncRefs(sdk, new ChildStoreManager(), '/project');
  useDirectoryStore.setState({ currentDirectory: '/project' });
  useSessionUIStore.setState({ currentSessionId: 'ses_open', currentSessionDirectory: '/project/worktree' });

  // Past the view check, the panel opens and waits for the item's receipt.
  expect(openGuestFrameSurface('plugin:repro', '/project/worktree', guest, { item })).toBeInstanceOf(Promise);
});

test('a session moved to a new worktree opens destinations there while the old worktree keeps a stale copy', () => {
  const manager = new ChildStoreManager();
  manager.ensureChild('/new-worktree', { bootstrap: false }).setState({ session: [session('/new-worktree', 10)] });
  manager.ensureChild('/old-worktree', { bootstrap: false }).setState({ session: [session('/old-worktree', 1)] });
  setSyncRefs(sdk, manager, '/new-worktree');
  useDirectoryStore.setState({ currentDirectory: '/new-worktree' });
  useSessionUIStore.setState({ currentSessionId: 'ses_open', currentSessionDirectory: '/new-worktree' });

  expect(openGuestFrameSurface('plugin:repro', '/new-worktree', guest, { item })).toBeInstanceOf(Promise);
});
