import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { HostRequestError } from '@openchamber/sdk';

import { buildGuestReadyFeatures } from '@/lib/guests/ready-features';
import { openGuestSessionFromFrame } from '@/lib/guests/workspace';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { markMiniChatWindow, resetMiniChatWindowForTests } from '@/lib/miniChatWindow';
import { peekMessageFocus, releaseMessageFocusOutside } from '@/lib/router/messageFocus';
import { resolveZoneActiveTab, shownContextModes } from '@/lib/workspace/zones';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useRightSlotStore } from './rightSlot';

const REPO = '/repo';
const session = (id: string, directory: string) => ({ id, title: `Title of ${id}`, directory, projectID: 'p', time: { created: 1, updated: 1 } });

const panel = () => useUIStore.getState().contextPanelByDirectory[REPO];
const chatShown = () => shownContextModes(panel(), useUIStore.getState().contextSurfaceZones).has('chat');
const activeTab = () => {
  const state = panel();
  return state ? resolveZoneActiveTab(state, useUIStore.getState().contextSurfaceZones, 'right') : null;
};
const openBeside = (sessionId: string, messageId?: string) => openGuestSessionFromFrame(sessionId, { messageId, placement: 'side' });
const refusal = (sessionId: string) => openBeside(sessionId).then(() => null, (error) => (error instanceof HostRequestError ? error.code : error));

const selection = useSessionUIStore.getState();
const directory = useDirectoryStore.getState().currentDirectory;

beforeEach(() => {
  const sessions = [session('main', REPO), session('one', REPO), session('two', '/other-project')];
  useGlobalSessionsStore.setState(JSON.parse(JSON.stringify({ activeSessions: sessions, archivedSessions: [], status: 'ready' })));
  useGlobalSessionsStore.setState({ entityById: new Map(useGlobalSessionsStore.getState().activeSessions.map((entry) => [entry.id, entry])) });
  useSessionUIStore.setState({ currentSessionId: 'main', currentSessionDirectory: REPO });
  useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {}, openGuestPageId: null });
});

afterEach(() => {
  releaseMessageFocusOutside(null);
  releaseMessageFocusOutside(null, true);
  resetMiniChatWindowForTests();
  useRightSlotStore.setState({ chatCovered: false });
  useContextWindowStore.setState({ detached: false });
  useGlobalSessionsStore.setState({ activeSessions: [], archivedSessions: [], entityById: new Map() });
  useSessionUIStore.setState({ currentSessionId: selection.currentSessionId, currentSessionDirectory: selection.currentSessionDirectory });
  useDirectoryStore.setState({ currentDirectory: directory });
  useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {}, openGuestPageId: null });
});

describe('an extension opening a session beside the main chat', () => {
  test('opens a closed panel on it and leaves the main chat where it was', async () => {
    await openBeside('one', 'msg_1');
    expect(chatShown()).toBe(true);
    expect(activeTab()).toMatchObject({ mode: 'chat', dedupeKey: 'session:one', targetDirectory: REPO, label: 'Title of one' });
    expect(useSessionUIStore.getState().currentSessionId).toBe('main');
    expect(peekMessageFocus('one')).toBeNull();
    expect(peekMessageFocus('one', true)?.messageId).toBe('msg_1');
  });

  test('adds a session of another project in front of the one already there, and comes back to the first', async () => {
    await openBeside('one');
    await openBeside('two');
    expect(activeTab()).toMatchObject({ dedupeKey: 'session:two', targetDirectory: '/other-project' });
    await openBeside('one');
    expect(activeTab()?.dedupeKey).toBe('session:one');
    expect(panel()?.tabs.map((tab) => tab.dedupeKey).sort()).toEqual(['session:one', 'session:two']);
  });

  test('keeps the session the main chat already shows there, and jumps only for a message', async () => {
    await openBeside('main');
    expect(chatShown()).toBe(false);
    expect(peekMessageFocus('main')).toBeNull();
    await openBeside('main', 'msg_1');
    expect(chatShown()).toBe(false);
    expect(peekMessageFocus('main')?.messageId).toBe('msg_1');
  });

  test('keeps a full-screen page open, and shows the main session beside it, since the page covers the main chat', async () => {
    useUIStore.setState({ openGuestPageId: 'board' });
    useRightSlotStore.setState({ chatCovered: true });
    await openBeside('main');
    expect(chatShown()).toBe(true);
    expect(useUIStore.getState().openGuestPageId).toBe('board');
  });

  test('refuses, and opens nothing, where the side chat cannot be seen', async () => {
    useUIStore.setState({ contextSurfaceZones: { chat: 'bottom' } });
    useRightSlotStore.setState({ chatCovered: true });
    expect(await refusal('one')).toBe('UNSUPPORTED');
    useRightSlotStore.setState({ chatCovered: false });
    markMiniChatWindow();
    expect(await refusal('one')).toBe('UNSUPPORTED');
    resetMiniChatWindowForTests();
    expect(panel()).toBeUndefined();
    expect(useSessionUIStore.getState().currentSessionId).toBe('main');
  });

  test('names an unknown session, a missing folder and an unreachable detached window', async () => {
    expect(await refusal('gone')).toBe('NO_SESSION');
    useContextWindowStore.setState({ detached: true });
    expect(await refusal('one')).toBe('HOST_UNAVAILABLE');
    useContextWindowStore.setState({ detached: false });
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
    useDirectoryStore.setState({ currentDirectory: '' });
    expect(await refusal('one')).toBe('NO_DIRECTORY');
  });

  test('is advertised only where a side chat exists', () => {
    const features = () => buildGuestReadyFeatures({ surface: 'status', headless: false, isPopover: false, hasStorageId: false, hasStatusControls: false });
    expect(features().openSessionSide).toBe(true);
    markMiniChatWindow();
    expect(features().openSessionSide).toBeUndefined();
  });
});
