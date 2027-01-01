import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { I18nKey } from '@/lib/i18n';
import { readChatDraft, writeChatDraft } from '@/lib/chatDraftPersistence';
import { opencodeClient } from '@/lib/opencode/client';
import type { Session, SessionStatus } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getLeadAvatar, isLeadSession, withLeadAvatar, withSessionLead } from '@/lib/sessionLead';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { GLOBAL_SESSION_TAB_SCOPE, useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { useUIStore } from '@/stores/useUIStore';
import { ChildStoreManager } from '@/sync/child-store';
import { replaceGlobalSessionStatusById, setSessionParentResolver } from '@/sync/global-session-status';
import { useSelectionStore } from '@/sync/selection-store';
import { setActionRefs } from '@/sync/session-actions';
import { usePendingSessionRemovalStore } from '@/sync/session-optimistic-edits';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { toast } from '@/components/ui';
import { canStartFromSession, startFromSession } from './newFromSession';
import { undoArchive } from './sessionSubtreeActions';

const NODE_DIRECTORY = '/nodes/a1b2c3d4e5f6/repo';
const t = (key: I18nKey) => key;
const startNewLeadInPlace = (id: string, translate: typeof t, open?: (created: Session) => void) => startFromSession(id, { kind: 'lead', place: 'inPlace', open }, translate);

const session = (id: string, over: Partial<Session> = {}): Session => ({
  id,
  projectID: 'project',
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  directory: '/workspace',
  time: { created: 1, updated: 1 },
  ...over,
});

const oldLead = (over: Partial<Session> = {}): Session => session('old', {
  title: 'Starless Siege',
  agent: 'build',
  model: { providerID: 'anthropic', id: 'opus', variant: 'high' },
  metadata: withLeadAvatar(withSessionLead({ openchamber: { lead: { brief: 'old brief' } } }, true, 5), 5, { icon: 'bot', color: 'string' }),
  ...over,
});

const face = (lead: Session) => {
  const { icon, color } = getLeadAvatar(lead) ?? {};
  return { icon, color };
};

const original = {
  sessions: useGlobalSessionsStore.getState(),
  ui: useSessionUIStore.getState(),
  tabs: useSessionTabsStore.getState(),
  shell: useUIStore.getState(),
};
const spies: Array<{ mockRestore: () => void }> = [];
let childStores: ChildStoreManager;
let events: string[];
let errors: unknown[];
let created: Array<{ params: Parameters<typeof opencodeClient.createSession>[0]; directory: string | null | undefined }>;
let statuses: Array<Record<string, SessionStatus> | null>;
let statusReads: Array<string | null | undefined>;
let createFails: boolean;
let archiveFails: boolean;

const add = (...sessions: Session[]) => useGlobalSessionsStore.getState().upsertSessions(sessions);
const openTabs = (tabIds: string[], current: string | null, previewTabId: string | null = null) => {
  useSessionTabsStore.setState({ tabIds, previewTabId });
  useSessionUIStore.setState({ currentSessionId: current });
};
const tabs = () => useSessionTabsStore.getState();
const current = () => useSessionUIStore.getState().currentSessionId;
const archive = (ids: string[]) => {
  events.push(`archive ${ids.join(',')} while ${current()} is open`);
  if (archiveFails) return { archivedIds: [], failedIds: ids };
  const { entityById, upsertSessions } = useGlobalSessionsStore.getState();
  upsertSessions(ids.flatMap((id) => {
    const held = entityById.get(id);
    return held ? [{ ...held, time: { ...held.time, archived: 9 } }] : [];
  }));
  return { archivedIds: ids, failedIds: [] };
};

beforeEach(() => {
  events = [];
  errors = [];
  created = [];
  statuses = [];
  statusReads = [];
  createFails = false;
  archiveFails = false;
  childStores = new ChildStoreManager();
  setActionRefs(childStores, () => '/workspace');
  replaceGlobalSessionStatusById(new Map());
  setSessionParentResolver((id) => useGlobalSessionsStore.getState().entityById.get(id)?.parentID ?? undefined);
  useSessionTabsStore.setState({ tabIds: [], previewTabId: null, pinOnOpenIds: [], scope: GLOBAL_SESSION_TAB_SCOPE, sets: {} });
  useUIStore.setState({ sessionTabsEnabled: true });
  useSessionUIStore.setState({
    currentSessionId: null,
    setCurrentSession: (id) => {
      events.push(`open ${id}`);
      useSessionUIStore.setState({ currentSessionId: id });
    },
    archiveSession: async (id) => archive([id]).failedIds.length === 0,
    archiveSessions: async (ids) => archive(ids),
    unarchiveSessions: async (ids) => {
      const { entityById, upsertSessions } = useGlobalSessionsStore.getState();
      upsertSessions(ids.flatMap((id) => {
        const held = entityById.get(id);
        return held ? [{ ...held, time: { created: 1, updated: 10 } }] : [];
      }));
      return { restoredIds: ids, failedIds: [] };
    },
  });
  spies.push(
    spyOn(console, 'error').mockImplementation(() => undefined),
    spyOn(globalThis, 'fetch').mockImplementation(Object.assign(async () => new Response('{}', { status: 503 }), { preconnect: () => undefined })),
    spyOn(toast, 'error').mockImplementation((message) => { errors.push(message); return 1; }),
    spyOn(opencodeClient, 'captureSessionCleanup').mockImplementation(async () => async () => undefined),
    spyOn(opencodeClient, 'getActiveSessionStatuses').mockImplementation(async (directory) => {
      statusReads.push(directory);
      const next = statuses.shift();
      return next === undefined ? {} : next;
    }),
    spyOn(opencodeClient, 'createSession').mockImplementation(async (params, directory) => {
      created.push({ params, directory });
      if (createFails) throw new Error('offline');
      events.push('create');
      return session(`new-${created.length}`, {
        title: params?.title ?? 'New session', directory: directory ?? '', metadata: params?.metadata,
      });
    }),
  );
});

afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore();
  useGlobalSessionsStore.setState(original.sessions, true);
  useSessionUIStore.setState(original.ui, true);
  useSessionTabsStore.setState(original.tabs, true);
  useUIStore.setState(original.shell, true);
  childStores.disposeAll();
});

describe('what the new lead carries over', () => {
  test('a lead hands on its name, face, agent, model and variant, and nothing else', async () => {
    const old = oldLead();
    add(old);
    openTabs(['old'], 'other');
    await startNewLeadInPlace('old', t);

    const [{ params, directory }] = created;
    expect(directory).toBe('/workspace');
    expect(params?.title).toBe('Starless Siege');
    expect(params?.agent).toBe('build');
    expect(params?.model).toEqual({ providerID: 'anthropic', id: 'opus', variant: 'high' });
    const lead = session('x', { metadata: params?.metadata });
    expect(isLeadSession(lead)).toBe(true);
    expect(face(lead)).toEqual(face(old));
    expect(JSON.stringify(params?.metadata)).not.toContain('old brief');
    expect(useSelectionStore.getState().getSessionModelSelection('new-1')).toEqual({ providerId: 'anthropic', modelId: 'opus' });
  });

  test('a lead that never picked a face keeps the one it shows', async () => {
    const old = oldLead({ metadata: withSessionLead({}, true, 5) });
    add(old);
    openTabs(['old'], 'other');
    await startNewLeadInPlace('old', t);
    expect(face(session('x', { metadata: created[0].params?.metadata }))).toEqual(face(old));
  });

  test('an ordinary session gives way to a lead named the normal way', async () => {
    add(session('old', { title: 'Fix login' }));
    openTabs(['old'], 'other');
    await startNewLeadInPlace('old', t);
    expect(created[0].params?.title).toBeUndefined();
    expect(isLeadSession(session('x', { metadata: created[0].params?.metadata }))).toBe(true);
  });

  test('a lead on a connected machine starts its successor there', async () => {
    add(oldLead({ directory: NODE_DIRECTORY }));
    openTabs(['old'], 'old');
    await startNewLeadInPlace('old', t);
    expect(created[0].directory).toBe(NODE_DIRECTORY);
    expect(statusReads).toEqual([NODE_DIRECTORY, NODE_DIRECTORY]);
    expect(useGlobalSessionsStore.getState().entityById.get('old')?.time.archived).toBe(9);
  });
});

describe('the tab', () => {
  test('takes the exact place and is open before the old session is archived', async () => {
    add(session('a'), oldLead(), session('b'));
    openTabs(['a', 'old', 'b'], 'old');
    await startNewLeadInPlace('old', t);
    expect(tabs().tabIds).toEqual(['a', 'new-1', 'old', 'b']);
    expect(tabs().previewTabId).toBeNull();
    expect(events).toEqual(['create', 'open new-1', 'archive old while new-1 is open']);
    expect(usePendingSessionRemovalStore.getState().ids.size).toBe(0);
  });

  test('stays in the background when the old tab was, and stays a preview', async () => {
    add(session('a'), oldLead());
    openTabs(['a', 'old'], 'a', 'old');
    await startNewLeadInPlace('old', t);
    expect(tabs().tabIds).toEqual(['a', 'new-1', 'old']);
    expect(tabs().previewTabId).toBe('new-1');
    expect(current()).toBe('a');
  });

  test('a session without a tab opens its new lead', async () => {
    add(oldLead());
    openTabs(['a'], 'a');
    await startNewLeadInPlace('old', t);
    expect(current()).toBe('new-1');
  });

  test('a caller without a tab bar shows the lead itself', async () => {
    add(oldLead());
    const shown: string[] = [];
    await startNewLeadInPlace('old', t, (lead) => shown.push(lead.id));
    expect(shown).toEqual(['new-1']);
  });
});

describe('beside the old session', () => {
  test('a new lead opens in a kept tab after it, and the old one goes on running', async () => {
    add(session('a'), oldLead(), session('b'));
    openTabs(['a', 'old', 'b'], 'a', 'a');
    replaceGlobalSessionStatusById(new Map([['old', { status: { type: 'busy' }, directory: '/workspace' }]]));
    await startFromSession('old', { kind: 'lead', place: 'beside' }, t);
    expect(tabs().tabIds).toEqual(['a', 'old', 'new-1', 'b']);
    expect(tabs().previewTabId).toBe('a');
    expect(events).toEqual(['create', 'open new-1']);
    expect(errors).toEqual([]);
  });

  test('a new lead beside a lead is its own, with the same agent and model', async () => {
    const old = oldLead();
    add(old);
    openTabs(['old'], 'old');
    await startFromSession('old', { kind: 'lead', place: 'beside' }, t);
    const [{ params }] = created;
    expect(params?.title).toBeUndefined();
    expect(params?.agent).toBe('build');
    expect(params?.model).toEqual({ providerID: 'anthropic', id: 'opus', variant: 'high' });
    expect(isLeadSession(session('x', { metadata: params?.metadata }))).toBe(true);
    expect(JSON.stringify(params?.metadata)).not.toContain('old brief');
  });

  test('a session without a tab still gets the new one a kept tab', async () => {
    add(oldLead());
    openTabs(['a'], 'a');
    await startFromSession('old', { kind: 'session', place: 'beside' }, t);
    expect(tabs().pinOnOpenIds).toEqual(['new-1']);
    expect(current()).toBe('new-1');
  });
});

describe('a new ordinary session', () => {
  test('is no lead, in place or beside, also from a lead', async () => {
    add(oldLead());
    openTabs(['old'], 'old');
    await startFromSession('old', { kind: 'session', place: 'beside' }, t);
    await startFromSession('old', { kind: 'session', place: 'inPlace' }, t);
    for (const { params } of created) {
      expect(params?.title).toBeUndefined();
      expect(isLeadSession(session('x', { metadata: params?.metadata }))).toBe(false);
    }
    expect(tabs().tabIds).toEqual(['new-2', 'old', 'new-1']);
    expect(useGlobalSessionsStore.getState().entityById.get('old')?.time.archived).toBe(9);
  });

  test('names itself in its errors', async () => {
    add(oldLead());
    openTabs(['old'], 'old');
    createFails = true;
    await startFromSession('old', { kind: 'session', place: 'inPlace' }, t);
    expect(errors).toEqual(['sessions.sidebar.session.newSession.createFailed']);
  });
});

describe('running sessions', () => {
  test('nothing changes while the session runs', async () => {
    add(oldLead());
    openTabs(['old'], 'old');
    statuses = [{ old: { type: 'busy' } }];
    await startNewLeadInPlace('old', t);
    expect(created).toEqual([]);
    expect(events).toEqual([]);
    expect(tabs().tabIds).toEqual(['old']);
    expect(errors).toEqual(['sessions.sidebar.session.newLead.running']);
  });

  test('nothing changes while a session under it runs, in another folder and two levels down', async () => {
    add(oldLead(), session('child', { parentID: 'old', directory: '/worktree' }), session('grandchild', { parentID: 'child', directory: NODE_DIRECTORY }));
    openTabs(['old'], 'old');
    statuses = [{}, { grandchild: { type: 'busy' } }];
    await startNewLeadInPlace('old', t);
    expect(statusReads).toEqual(['/workspace', NODE_DIRECTORY]);
    expect(events).toEqual([]);
    expect(errors).toEqual(['sessions.sidebar.session.newLead.running']);
  });

  test('a status that cannot be read counts as running', async () => {
    add(oldLead());
    openTabs(['old'], 'old');
    statuses = [null];
    await startNewLeadInPlace('old', t);
    expect(events).toEqual([]);
    expect(errors).toEqual(['sessions.sidebar.session.newLead.unchecked']);
  });

  test('a session that starts running meanwhile is not archived', async () => {
    add(oldLead());
    openTabs(['old'], 'old');
    statuses = [{}, { old: { type: 'busy' } }];
    await startNewLeadInPlace('old', t);
    expect(events).toEqual(['create', 'open new-1']);
    expect(tabs().tabIds).toEqual(['new-1', 'old']);
    expect(usePendingSessionRemovalStore.getState().ids.size).toBe(0);
    expect(errors).toEqual(['sessions.sidebar.session.newLead.notArchived']);
  });
});

describe('failures and undo', () => {
  test('a failed create changes nothing', async () => {
    add(oldLead());
    openTabs(['a', 'old'], 'old');
    createFails = true;
    await startNewLeadInPlace('old', t);
    expect(events).toEqual([]);
    expect(tabs().tabIds).toEqual(['a', 'old']);
    expect(current()).toBe('old');
    expect(errors).toEqual(['sessions.sidebar.session.newLead.createFailed']);
  });

  test('a failed archive keeps both and shows the archive error', async () => {
    add(oldLead());
    openTabs(['old'], 'old');
    archiveFails = true;
    await startNewLeadInPlace('old', t);
    expect(tabs().tabIds).toEqual(['new-1', 'old']);
    expect(useGlobalSessionsStore.getState().entityById.get('old')?.time.archived).toBeUndefined();
    expect(usePendingSessionRemovalStore.getState().ids.size).toBe(0);
    expect(errors).toEqual(['sessions.sidebar.session.archive.error']);
  });

  test('the sessions under it are archived with it, and Undo returns them beside the open new lead', async () => {
    add(oldLead(), session('child', { parentID: 'old' }));
    openTabs(['old'], 'old');
    await startNewLeadInPlace('old', t);
    expect(events.at(-1)).toBe('archive old,child while new-1 is open');

    await undoArchive(['old', 'child'], null, getRuntimeKey(), t);
    const { entityById } = useGlobalSessionsStore.getState();
    expect(entityById.get('old')?.time.archived).toBeUndefined();
    expect(entityById.has('new-1')).toBe(true);
    expect(tabs().tabIds).toEqual(['new-1', 'old']);
    expect(current()).toBe('new-1');
  });

  test('a double click makes one lead, and the item works again afterwards', async () => {
    add(oldLead());
    openTabs(['old'], 'old');
    archiveFails = true;
    await Promise.all([startNewLeadInPlace('old', t), startNewLeadInPlace('old', t)]);
    expect(created).toHaveLength(1);
    await startNewLeadInPlace('old', t);
    expect(created).toHaveLength(2);
  });

  test('an unsent draft stays with the old session', async () => {
    const values = new Map<string, string>();
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (!descriptor) {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) },
      });
    }
    try {
      add(oldLead());
      openTabs(['old'], 'old');
      const draft = { runtimeKey: getRuntimeKey(), directory: '/workspace', sessionId: 'old' };
      writeChatDraft(draft, 'not sent yet', []);
      await startNewLeadInPlace('old', t);
      expect(readChatDraft(draft).text).toBe('not sent yet');
      expect(readChatDraft({ ...draft, sessionId: 'new-1' }).text).toBe('');
    } finally {
      if (!descriptor) Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });
});

test('is not offered for archived sessions, subagents or sessions another agent runs', () => {
  expect(canStartFromSession(oldLead())).toBe(true);
  expect(canStartFromSession(session('plain'))).toBe(true);
  expect(canStartFromSession(session('archived', { time: { created: 1, updated: 1, archived: 2 } }))).toBe(false);
  expect(canStartFromSession(session('subagent', { parentID: 'old' }))).toBe(false);
  expect(canStartFromSession(session('worker', { metadata: { openchamber: { kind: 'operator-child', parentID: 'old' } } }))).toBe(false);
  expect(canStartFromSession(session('remote-worker', {
    metadata: { openchamber: { kind: 'operator-child', remoteOwner: { hub: 'hub', hubLabel: 'Hub', sessionId: 'old' } } },
  }))).toBe(false);
});
