import { afterEach, describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { GLOBAL_SESSION_TAB_SCOPE, useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { hideSessionsUntilSettled } from '@/sync/session-optimistic-edits';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { activateSessionTabByIndex } from './sessionTabs';

const session = (id: string): Session => ({
  id,
  projectID: 'project',
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  directory: '/workspace',
  time: { created: 1, updated: 1 },
});

describe('activateSessionTabByIndex', () => {
  const original = useSessionUIStore.getState();

  afterEach(() => {
    useSessionUIStore.setState({ currentSessionId: original.currentSessionId, setCurrentSession: original.setCurrentSession });
  });

  test('skips a session waiting on its delete, as its tab is not shown', () => {
    const opened: Array<string | null> = [];
    useGlobalSessionsStore.getState().upsertSessions([session('a'), session('b'), session('c')]);
    useSessionTabsStore.setState({ tabIds: ['a', 'b', 'c'], previewTabId: null, pinOnOpenIds: [], scope: GLOBAL_SESSION_TAB_SCOPE, sets: {} });
    useSessionUIStore.setState({ currentSessionId: 'c', setCurrentSession: (id) => { opened.push(id); } });
    const release = hideSessionsUntilSettled(['a']);

    expect(activateSessionTabByIndex(0)).toBe(true);
    release();

    expect(opened).toEqual(['b']);
  });
});
