import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { getSafeSessionStorage } from '@/stores/utils/safeStorage';
import { openGuestSurfaceInContextWindow, startContextWindowOwner } from './owner';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { openSessionInOwner, startContextWindowPanel } from './panel';
import { contextWindowMessageSchema, openContextWindowChannel, type ContextWindowMessage } from './protocol';
import { askPanelForCommentEdits } from './panelCommentEdits';
import { setContextActionForwarder } from './routing';
import { peekMessageFocus, releaseMessageFocusOutside } from '@/lib/router/messageFocus';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { fileCommentKey, fileCommentStore } from '@/lib/unfinishedComments';
import { getInlineCommentDraftKey, useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import * as role from './role';
import { useContextWindowStore } from './store';
import { startIdleClock } from '@/test/idle-clock';

let restoreClock: () => void = () => undefined;
beforeEach(() => { restoreClock = startIdleClock(); });
afterEach(() => restoreClock());

test('the owner receives a failure reply when the detached tab cannot open', async () => {
  const dom = new Window({ url: 'http://context.test/' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  const storage = getSafeSessionStorage();
  const ownerId = 'test-owner';
  storage.setItem('openchamber.window-id', ownerId);
  storage.setItem('openchamber.context-window.detached', '1');
  const context = useContextWindowStore.getState();
  const projects = useProjectsStore.getState();
  const ui = useUIStore.getState();
  useContextWindowStore.setState({ followedDirectory: '/repo' });
  useProjectsStore.setState({ projects: [{ id: 'project', path: '/repo' }], activeProjectId: 'project' });
  ui.openContextSurface('/repo', 'notes');
  useUIStore.setState({ setProjectContextTab: () => { throw new Error('Could not set the tab'); } });
  const stopOwner = startContextWindowOwner();
  // The two actual channel listeners share a test process, but the panel has its own URL.
  const panelRole = spyOn(role, 'contextWindowOwnerId');
  panelRole.mockReturnValue(ownerId);
  const stopPanel = startContextWindowPanel();
  try {
    expect(await openGuestSurfaceInContextWindow('/repo', { tab: 'todos' })).toMatchObject({
      ok: false,
      code: 'HOST_UNAVAILABLE',
      message: 'The detached context panel could not open the surface.',
    });
  } finally {
    stopPanel();
    panelRole.mockRestore();
    stopOwner();
    useContextWindowStore.setState(context);
    useProjectsStore.setState(projects);
    useUIStore.setState(ui);
    storage.removeItem('openchamber.window-id');
    storage.removeItem('openchamber.context-window.detached');
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
    await dom.happyDOM.close();
  }
}, 2000);

test('a session asked for at the side opens in the detached window and answers once it is there', async () => {
  const dom = new Window({ url: 'http://context.test/' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  const storage = getSafeSessionStorage();
  const ownerId = 'side-owner';
  storage.setItem('openchamber.window-id', ownerId);
  storage.setItem('openchamber.context-window.detached', '1');
  const context = useContextWindowStore.getState();
  useContextWindowStore.setState({ followedDirectory: '/repo' });
  const stopOwner = startContextWindowOwner();
  const panelRole = spyOn(role, 'contextWindowOwnerId');
  panelRole.mockReturnValue(ownerId);
  const stopPanel = startContextWindowPanel();
  // Both ends share this process; the panel window itself never forwards, so its own store runs the open.
  setContextActionForwarder(null);
  const selection = useSessionUIStore.getState();
  const destination = { sessionId: 'ses_1', sessionDirectory: '/other', title: 'One', messageId: 'msg_1' };
  try {
    expect(await openGuestSurfaceInContextWindow('/elsewhere', destination)).toMatchObject({ ok: false, code: 'UNSUPPORTED' });
    expect(await openGuestSurfaceInContextWindow('/repo', destination)).toEqual({ ok: true });
    expect(useUIStore.getState().contextPanelByDirectory['/repo']?.tabs)
      .toMatchObject([{ mode: 'chat', dedupeKey: 'session:ses_1', targetDirectory: '/other', label: 'One' }]);
    expect(peekMessageFocus('ses_1', true)?.messageId).toBe('msg_1');

    // A frame in the panel window asks the main window, which sends the session back beside its own chat.
    const known = { id: 'ses_2', title: 'Two', directory: '/repo', projectID: 'p', time: { created: 1, updated: 1 } };
    useGlobalSessionsStore.setState({ entityById: new Map([[known.id, JSON.parse(JSON.stringify(known))]]) });
    useSessionUIStore.setState({ currentSessionId: 'ses_main', currentSessionDirectory: '/repo' });
    await openSessionInOwner('ses_2', { placement: 'side' });
    expect(useUIStore.getState().contextPanelByDirectory['/repo']?.tabs.map((tab) => tab.dedupeKey)).toEqual(['session:ses_1', 'session:ses_2']);
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_main');
  } finally {
    useGlobalSessionsStore.setState({ entityById: new Map() });
    useSessionUIStore.setState({ currentSessionId: selection.currentSessionId, currentSessionDirectory: selection.currentSessionDirectory });
    releaseMessageFocusOutside(null, true);
    stopPanel();
    panelRole.mockRestore();
    stopOwner();
    useContextWindowStore.setState(context);
    useUIStore.setState({ contextPanelByDirectory: {} });
    storage.removeItem('openchamber.window-id');
    storage.removeItem('openchamber.context-window.detached');
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
    await dom.happyDOM.close();
  }
}, 4000);

test('the owner gets the comment edits open in the panel window saved before it sends', async () => {
  const dom = new Window({ url: 'http://context.test/' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  const storage = getSafeSessionStorage();
  const ownerId = 'comment-owner';
  storage.setItem('openchamber.window-id', ownerId);
  storage.setItem('openchamber.context-window.detached', '1');
  const context = useContextWindowStore.getState();
  const target = { directory: '/repo', sessionKey: 'ses_1' };
  const drafts = useInlineCommentDraftStore.getState();
  const draftId = drafts.addDraft(target, { source: 'file', fileLabel: '/repo/a.ts', startLine: 1, endLine: 1, code: 'x', language: '', text: 'old words' });
  const targetKey = getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey);
  if (!draftId || !targetKey) throw new Error('comment was not created');
  const place = { runtimeKey: getRuntimeKey(), path: '/repo/a.ts', kind: 'line' as const };
  const edit = { selection: { start: 1, end: 1 }, text: 'new words', editing: { draftId, target, sessionId: target.sessionKey, savedText: 'old words' } };
  fileCommentStore.setState({ fields: { [fileCommentKey(place)]: { place, edits: { [targetKey]: edit } } } });

  expect(askPanelForCommentEdits(target, null)).toBeNull();
  const stopOwner = startContextWindowOwner();
  const panelRole = spyOn(role, 'contextWindowOwnerId');
  panelRole.mockReturnValue(ownerId);
  const listener = openContextWindowChannel();
  if (!listener) throw new Error('BroadcastChannel is required');
  const followed = new Promise<void>((resolve) => {
    listener.onmessage = (event: MessageEvent<ContextWindowMessage>) => { if (event.data.kind === 'follow') resolve(); };
  });
  let stopPanel = startContextWindowPanel();
  try {
    await followed;
    expect(await askPanelForCommentEdits(target, null)).toEqual({ saved: [{ draftId, text: 'new words' }], refused: null });
    expect(drafts.getDrafts(target)[0].text).toBe('new words');

    stopPanel();
    const missed: ContextWindowMessage[] = [];
    listener.onmessage = (event: MessageEvent<ContextWindowMessage>) => { if (event.data.kind === 'save-comment-edits') missed.push(event.data); };
    const askedAt = performance.now();
    expect(await askPanelForCommentEdits(target, null)).toBeNull();
    expect(performance.now() - askedAt).toBeLessThan(2500);

    fileCommentStore.setState({ fields: { [fileCommentKey(place)]: { place, edits: { [targetKey]: { ...edit, text: 'typed before the freeze' } } } } });
    stopPanel = startContextWindowPanel();
    expect(missed).toHaveLength(1);
    listener.postMessage(missed[0]);
    expect(await askPanelForCommentEdits({ ...target, sessionKey: 'ses_2' }, null)).toEqual({ saved: [], refused: null });
    expect(drafts.getDrafts(target)[0].text).toBe('new words');
  } finally {
    listener.close();
    stopPanel();
    panelRole.mockRestore();
    stopOwner();
    useContextWindowStore.setState(context);
    drafts.clearDrafts(target);
    storage.removeItem('openchamber.window-id');
    storage.removeItem('openchamber.context-window.detached');
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
    await dom.happyDOM.close();
  }
}, 4000);

test('a superseded reply crosses to the owner window still marked superseded', () => {
  const result = { ok: false, code: 'HOST_UNAVAILABLE', message: 'Replaced.', superseded: true } as const;
  expect(contextWindowMessageSchema.parse({ kind: 'guest-surface-opened', ownerId: 'owner', requestId: 'request', result })).toMatchObject({ result });
});
