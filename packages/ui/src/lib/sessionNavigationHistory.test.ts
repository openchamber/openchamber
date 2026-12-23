import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { navigateSessionHistory } from './sessionNavigationHistory';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { clearGuestPageDirty, setGuestPageDirty, useGuestPageDirtyStore } from '@/lib/guests/page-dirty';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { closeSessionTabAndActivateNeighbour, leaveFinishedSessions } from './sessionTabs';

useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo' }] });

const session = (id: string): Session => ({
  id,
  title: id,
  directory: '/repo',
  projectID: 'p1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

test('closing the active tab selects its neighbour without prompting when the dirty page stays open', () => {
  const tabs = useSessionTabsStore.getState();
  const first = 'dirty-tab-first';
  const neighbour = 'dirty-tab-neighbour';
  useSessionTabsStore.setState({ tabIds: [first, neighbour], previewTabId: null });
  useGlobalSessionsStore.setState({ activeSessions: [session(first), session(neighbour)] });
  useSessionUIStore.getState().setCurrentSession(first, '/repo');
  useUIStore.getState().setOpenGuestPage('tab-page');
  const token = Symbol('tab-page');
  setGuestPageDirty(token, { guestId: 'tab-page', runtimeKey: getRuntimeKey(), dirty: true });
  try {
    closeSessionTabAndActivateNeighbour(first);
    expect(useSessionTabsStore.getState().tabIds).toEqual([neighbour]);
    expect(useSessionUIStore.getState().currentSessionId).toBe(neighbour);
    expect(useUIStore.getState().openGuestPageId).toBe('tab-page');
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
  } finally {
    clearGuestPageDirty(token);
    useUIStore.getState().setOpenGuestPage(null);
    useSessionTabsStore.setState(tabs);
  }
});

test('archiving the open session moves to a tab still at work, not to an archived one', () => {
  const tabs = useSessionTabsStore.getState();
  const archived = { ...session('tab-archived'), time: { created: 1, updated: 1, archived: 2 } };
  useSessionTabsStore.setState({ tabIds: ['tab-open', archived.id, 'tab-work'], previewTabId: null });
  useGlobalSessionsStore.getState().applySnapshot([session('tab-open'), session('tab-work')], [archived]);
  useSessionUIStore.getState().setCurrentSession('tab-open', '/repo');
  try {
    leaveFinishedSessions(['tab-open']);
    expect(useSessionUIStore.getState().currentSessionId).toBe('tab-work');
  } finally {
    useGlobalSessionsStore.getState().applySnapshot([], []);
    useSessionTabsStore.setState(tabs);
  }
});

test('closing the last active tab opens a new session draft, not an archived neighbour', () => {
  const tabs = useSessionTabsStore.getState();
  const archived = { ...session('tab-archived'), time: { created: 1, updated: 1, archived: 2 } };
  useSessionTabsStore.setState({ tabIds: ['tab-open', archived.id], previewTabId: null });
  useGlobalSessionsStore.getState().applySnapshot([session('tab-open')], [archived]);
  useSessionUIStore.getState().setCurrentSession('tab-open', '/repo');
  try {
    closeSessionTabAndActivateNeighbour('tab-open');
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    expect(useSessionUIStore.getState().newSessionDraft.open).toBe(true);
  } finally {
    useGlobalSessionsStore.getState().applySnapshot([], []);
    useSessionTabsStore.setState(tabs);
  }
});

describe('sessionNavigationHistory', () => {
  test('steps back and forward through the visit order', () => {
    useGlobalSessionsStore.setState({ activeSessions: [session('s1'), session('s2'), session('s3')] });

    useSessionUIStore.setState({ currentSessionId: 's1' });
    useSessionUIStore.setState({ currentSessionId: 's2' });
    useSessionUIStore.setState({ currentSessionId: 's3' });

    expect(navigateSessionHistory(-1)).toBe(true);
    expect(useSessionUIStore.getState().currentSessionId).toBe('s2');
    expect(navigateSessionHistory(-1)).toBe(true);
    expect(useSessionUIStore.getState().currentSessionId).toBe('s1');
    expect(navigateSessionHistory(-1)).toBe(false);

    expect(navigateSessionHistory(1)).toBe(true);
    expect(useSessionUIStore.getState().currentSessionId).toBe('s2');
  });

  test('a fresh visit truncates the forward branch', () => {
    // Continues from the previous test's state: at s2 with s3 forward.
    useSessionUIStore.setState({ currentSessionId: 's1' });
    expect(navigateSessionHistory(1)).toBe(false);
    expect(navigateSessionHistory(-1)).toBe(true);
    expect(useSessionUIStore.getState().currentSessionId).toBe('s2');
  });

  test('skips and drops entries whose session no longer exists', () => {
    useSessionUIStore.setState({ currentSessionId: 's3' });
    useGlobalSessionsStore.setState({ activeSessions: [session('s1'), session('s3')] });
    // History behind s3 contains s2 (dead) then s1 (alive).
    expect(navigateSessionHistory(-1)).toBe(true);
    expect(useSessionUIStore.getState().currentSessionId).toBe('s1');
  });

  test('skips archived sessions in both directions', () => {
    const archived = { ...session('h2'), time: { created: 1, updated: 1, archived: 2 } };
    useGlobalSessionsStore.getState().applySnapshot([session('h1'), session('h2'), session('h3')], []);
    for (const id of ['h1', 'h2', 'h3', 'h2', 'h1']) useSessionUIStore.setState({ currentSessionId: id });
    expect(navigateSessionHistory(-1)).toBe(true);
    expect(navigateSessionHistory(-1)).toBe(true);
    expect(useSessionUIStore.getState().currentSessionId).toBe('h3');
    useGlobalSessionsStore.getState().applySnapshot([session('h1'), session('h3')], [archived]);
    try {
      expect(navigateSessionHistory(1)).toBe(true);
      expect(useSessionUIStore.getState().currentSessionId).toBe('h1');
      expect(navigateSessionHistory(-1)).toBe(true);
      expect(useSessionUIStore.getState().currentSessionId).toBe('h3');
      expect(navigateSessionHistory(-1)).toBe(true);
      expect(useSessionUIStore.getState().currentSessionId).toBe('h1');
    } finally {
      useGlobalSessionsStore.getState().applySnapshot([], []);
    }
  });

  test('moves through history without prompting when the dirty page stays open', () => {
    useGlobalSessionsStore.setState({ activeSessions: [session('s1'), session('s3')] });
    useSessionUIStore.setState({ currentSessionId: 's1' });
    useSessionUIStore.setState({ currentSessionId: 's3' });
    const token = Symbol('history-page');
    useUIStore.getState().setOpenGuestPage('history-page');
    setGuestPageDirty(token, { guestId: 'history-page', runtimeKey: getRuntimeKey(), dirty: true });
    try {
      expect(navigateSessionHistory(-1)).toBe(true);
      expect(useSessionUIStore.getState().currentSessionId).toBe('s1');
      expect(useUIStore.getState().openGuestPageId).toBe('history-page');
      expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    } finally {
      clearGuestPageDirty(token);
      useUIStore.getState().setOpenGuestPage(null);
    }
  });
});
