import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { notifySettingsSynced } from '@/lib/settingsSynced';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { showChatsSectionForNewChat } from './chats-section-visibility';

const CHATS = '/home/.config/openchamber/chats/2026-12-17';
const hadWindow = 'window' in globalThis;
if (!hadWindow) Object.assign(globalThis, { window: new EventTarget() });
afterAll(() => {
  if (!hadWindow) Reflect.deleteProperty(globalThis, 'window');
});
const originalHomeInfo = opencodeClient.getFilesystemHomeInfo;
opencodeClient.getFilesystemHomeInfo = async () => ({ home: '/home' });
await ensureChatsRootDirectory();
opencodeClient.getFilesystemHomeInfo = originalHomeInfo;

const session = (id: string, directory: string, parentID?: string): Session => ({
  id, directory, parentID, projectID: 'chats', title: id, time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const shown = () => useSessionDisplayStore.getState().showChatsSection;
const sessions = () => useGlobalSessionsStore.getState();

beforeEach(() => {
  useGlobalSessionsStore.setState({ activeSessions: [], archivedSessions: [], entityById: new Map(), hasLoaded: true });
  useSessionDisplayStore.getState().setShowChatsSection(false);
});

describe('Chats section brought back by a new chat', () => {
  test('hides again once the last chat is deleted, subsessions of the deleted chat included', () => {
    showChatsSectionForNewChat();
    sessions().upsertSessions([
      session('chat-a', `${CHATS}/session-a`),
      session('chat-a-child', `${CHATS}/session-a`, 'chat-a'),
      session('chat-b', `${CHATS}/session-b`),
      session('project', '/workspace/app'),
    ]);
    expect(shown()).toBe(true);

    sessions().removeSessions(['chat-a']);
    expect(shown()).toBe(true);

    sessions().removeSessions(['chat-b']);
    expect(shown()).toBe(false);
  });

  test('hides once the last chat is archived and shows again when the archive is undone', () => {
    showChatsSectionForNewChat();
    sessions().upsertSession(session('chat-a', `${CHATS}/session-a`));

    sessions().archiveSessions(['chat-a']);
    expect(shown()).toBe(false);

    sessions().upsertSession(session('chat-a', `${CHATS}/session-a`));
    expect(shown()).toBe(true);
  });

  test('stays shown when Chats was turned off and on again elsewhere', () => {
    showChatsSectionForNewChat();
    sessions().upsertSession(session('chat-a', `${CHATS}/session-a`));
    useSessionDisplayStore.setState({ showChatsSection: false });
    useSessionDisplayStore.setState({ showChatsSection: true });

    sessions().removeSessions(['chat-a']);
    expect(shown()).toBe(true);
  });

  test('stays shown when the person turned Chats on themselves', () => {
    showChatsSectionForNewChat();
    sessions().upsertSession(session('chat-a', `${CHATS}/session-a`));
    useSessionDisplayStore.getState().setShowChatsSection(true);

    sessions().removeSessions(['chat-a']);
    expect(shown()).toBe(true);
  });

  test('resumes following when the app started on another server comes back to this one', () => {
    const home = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    switchRuntimeEndpoint({ apiBaseUrl: 'http://other.test', runtimeKey: 'other' });
    useSessionDisplayStore.setState({ showChatsSection: false, chatsSectionFollowsChats: home.runtimeKey });
    notifySettingsSynced();
    switchRuntimeEndpoint(home);
    useSessionDisplayStore.setState({ showChatsSection: true });
    notifySettingsSynced();
    useGlobalSessionsStore.setState({ activeSessions: [], archivedSessions: [], entityById: new Map(), hasLoaded: true });
    sessions().upsertSession(session('chat-a', `${CHATS}/session-a`));

    sessions().removeSessions(['chat-a']);
    expect(shown()).toBe(false);
  });

  test('stays shown while the session list is still loading', () => {
    showChatsSectionForNewChat();
    sessions().upsertSession(session('chat-a', `${CHATS}/session-a`));
    useGlobalSessionsStore.setState({ hasLoaded: false });

    sessions().removeSessions(['chat-a']);
    expect(shown()).toBe(true);
  });
});
