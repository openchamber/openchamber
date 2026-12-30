import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestMessage, type HostMessage, type HostReadyContext } from '@openchamber/sdk';
import { Window } from 'happy-dom';

const NODE = 'a1b2c3d4e5f6';
const DIRECTORY = `/nodes/${NODE}/repo`;
const WINDOW_DIRECTORY = '/window';

class EventSourceFixture {
  static CLOSED = 2;
  static last: EventSourceFixture | null = null;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.last = this; }
  close() { this.readyState = EventSourceFixture.CLOSED; }
}

const dom = new Window({ url: 'http://machine.test' });
Object.defineProperty(dom.navigator, 'userActivation', { configurable: true, get: () => ({ isActive: false }) });
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, DOMParser: dom.DOMParser,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  MouseEvent: dom.MouseEvent, KeyboardEvent: dom.KeyboardEvent,
  MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom), EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

const machineGuest = {
  id: 'desk', name: 'Desk', icon: 'apps', version: '1.0.0', entry: 'machine.html', pageEntry: 'machine-page.html',
  capabilities: { requested: [], granted: [] },
  commands: [{ name: 'task', description: 'Open a task' }],
  actions: [
    { id: 'act', label: 'Act', where: 'message', mode: 'background' },
    { id: 'openact', label: 'Open act', where: 'message', mode: 'open' },
  ],
};
const machineFiles: string[] = [];
spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const address = input instanceof Request ? input.url : String(input);
  const { pathname } = new URL(address, 'http://machine.test');
  if (pathname.endsWith('/guests')) return Response.json({ guests: [machineGuest] });
  if (pathname.endsWith('/file')) {
    machineFiles.push(String(init?.body ?? ''));
    return new Response('<html><head></head><body>Desk</body></html>', { headers: { 'x-openchamber-file-type': 'text/html' } });
  }
  if (pathname === '/api/fs/home') return Response.json({ home: '/home/test', chatsRoot: '/chats', canonicalChatsRoot: '/chats', canonicalLegacyChatsRoot: '/home/test/.config/openchamber/chats' });
  if (pathname === '/api/location') return Response.json({ directory: WINDOW_DIRECTORY, project: { directory: WINDOW_DIRECTORY } });
  if (pathname === '/api/fs/stat') return Response.json({ exists: false });
  return Response.json([]);
});

const { createRoot } = await import('react-dom/client');
const { OpenCode } = await import('@opencode/client');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { opencodeClient } = await import('@/lib/opencode/client');
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { useGuestsStore } = await import('./store');
const { parseGuestCatalogJson } = await import('./parse');
const { setGuestScopePaths } = await import('./folders');
const { machineGuestOfMode, machineGuestTargetOfProvider } = await import('./machine-store');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useMachineInvocations, invokeMachineGuest } = await import('./machine-invocation');
const { runGuestAction } = await import('./run-action');
const { useUIStore } = await import('@/stores/useUIStore');
const { useGuestItemStore } = await import('./item-store');
const { normalizeContextPanelDirectoryKey } = await import('@/stores/ui/contextTabs');
const { openGuestSurface } = await import('./open-surface');
const { useGuestActions, useGuestCommands } = await import('@/hooks/useGuestSurfaces');
const { useChatGuestScope } = await import('./machine-scope-context');
type ChatGuestScope = import('./machine-scope-context').ChatGuestScope;
type GuestCommandEntry = import('./commands').GuestCommandEntry;
type GuestActionEntry = import('./actions').GuestActionEntry;
const { ChatGuestMachine } = await import('@/components/chat/column/ChatGuestMachine');
const { ChatColumnActionsContext, ChatColumnSessionContext } = await import('@/components/chat/chatColumnSession');
const { machinePluginMode } = await import('@/lib/surfaces/modes');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { I18nProvider } = await import('@/lib/i18n');
const { MachinePluginPane } = await import('@/components/layout/MachinePluginPane');
const { GuestPagePane } = await import('@/components/layout/GuestPagePane');
const { useMachineGuestsWatch } = await import('./machine-store');
const { zoneOfMode } = await import('@/lib/workspace/zones');

const theme = getDefaultTheme(false);
const themeContext = {
  currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
  reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
  themeMode: 'light' as const, setThemeMode: () => {},
  lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
};

const session = (id: string, directory: string) => ({
  id, projectID: 'proj_1', directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
type ProbeResult = { scope: ChatGuestScope | null; commands: GuestCommandEntry[]; actions: GuestActionEntry[] };
const captured: Record<string, ProbeResult> = {};
function Probe({ slot }: { slot: string }) {
  const scope = useChatGuestScope();
  const commands = useGuestCommands(new Set());
  const actions = useGuestActions();
  captured[slot] = { scope, commands, actions };
  return null;
}
const runtimeKey = getRuntimeKey();
const sdk = OpenCode.make({ baseUrl: 'http://machine.test/', fetch: globalThis.fetch });
const childStores = new ChildStoreManager();
const sync = {
  sdk, childStores, runtimeKey, directory: WINDOW_DIRECTORY,
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => WINDOW_DIRECTORY, subscribe: () => () => undefined },
};
const pinnedActions = { pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} };
const t: Parameters<typeof runGuestAction>[2] = (key) => key;
function Column({ slot, sessionId, directory, pinned = true }: { slot: string; sessionId: string | null; directory: string | null; pinned?: boolean }) {
  return (
    <ChatColumnSessionContext.Provider value={{ sessionId, directory }}>
      <ChatColumnActionsContext.Provider value={{ ...pinnedActions, pinned }}>
        <ChatGuestMachine><Probe slot={slot} /></ChatGuestMachine>
      </ChatColumnActionsContext.Provider>
    </ChatColumnSessionContext.Provider>
  );
}
const draw = (children: React.ReactNode) => act(async () => root.render(
  <SyncRuntimeContext.Provider value={sync}>{children}</SyncRuntimeContext.Provider>,
));
const flush = () => act(async () => { for (let turn = 0; turn < 50; turn += 1) await Promise.resolve(); });
let root: ReturnType<typeof createRoot>;
const previousDraft = useSessionUIStore.getState().newSessionDraft;
beforeEach(async () => {
  Object.keys(captured).forEach((key) => delete captured[key]);
  await act(async () => applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online', projects: [] }])));
  setGuestScopePaths([WINDOW_DIRECTORY]);
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_a', session('ses_a', DIRECTORY)], ['ses_b', session('ses_b', DIRECTORY)],
    ['ses_window', session('ses_window', WINDOW_DIRECTORY)],
  ]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_window', currentSessionDirectory: WINDOW_DIRECTORY, newSessionDraft: { ...previousDraft, open: false } });
  const localCatalog = parseGuestCatalogJson(JSON.stringify({ guests: [{
    ...machineGuest, commands: [{ name: 'localcmd', description: 'Local' }],
    actions: [{ id: 'localact', label: 'Local act', where: 'message', mode: 'background' }],
  }] }));
  useGuestsStore.setState({ status: 'ready', runtimeKey: getRuntimeKey(), guests: localCatalog?.guests ?? [] });
  useMachineInvocations.setState({ requests: [] });
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(async () => {
  await act(async () => root.unmount());
  useSessionUIStore.setState({ newSessionDraft: previousDraft });
});
afterAll(() => { sync.messageLoader.dispose(); dom.happyDOM.close(); });

const waitForMachineGuests = async () => {
  for (let round = 0; round < 50 && machineGuestOfMode(machinePluginMode(NODE, 'desk')) === null; round += 1) {
    await flush();
  }
  expect(machineGuestOfMode(machinePluginMode(NODE, 'desk'))?.id).toBe('desk');
};

test('a pinned machine chat takes commands and actions from its own machine, not the window local extension', async () => {
  await draw(<>
    <Probe slot="window" />
    <Column slot="pinned" sessionId="ses_a" directory={DIRECTORY} />
  </>);
  await waitForMachineGuests();
  await flush();
  expect(captured.window.commands).toMatchObject([{ guestId: 'desk', command: { name: 'localcmd' } }]);
  expect(captured.window.actions).toMatchObject([{ guest: { id: 'desk' }, action: { id: 'localact' } }]);
  expect(captured.pinned.commands).toMatchObject([{ nodeId: NODE, guestId: 'desk', command: { name: 'task' } }]);
  expect(captured.pinned.actions.find((entry) => entry.action.id === 'act')).toMatchObject({ nodeId: NODE, guest: { id: 'desk' }, action: { id: 'act' } });
});

test('two columns on one machine keep their own session and ignore the window session', async () => {
  await draw(<><Column slot="a" sessionId="ses_a" directory={DIRECTORY} /><Column slot="b" sessionId="ses_b" directory={DIRECTORY} /></>);
  await waitForMachineGuests();
  const scopeA = captured.a.scope;
  const scopeB = captured.b.scope;
  expect([scopeA?.sessionId, scopeB?.sessionId]).toEqual(['ses_a', 'ses_b']);
  if (!scopeA || !scopeB) throw new Error('Expected both column scopes');
  const invoke = (scope: ChatGuestScope) =>
    invokeMachineGuest(NODE, 'desk', { type: 'resolve', payload: { command: 'task', args: '' } }, scope);
  const wrong = invokeMachineGuest(NODE, 'desk', { type: 'action', payload: {
    kind: 'message', action: 'act', sessionId: 'ses_b', sessionTitle: 'B', directory: DIRECTORY, messageId: 'm1', role: 'assistant', text: 'Hello',
  } }, scopeA);
  expect(await wrong).toBeNull();
  const first = invoke(scopeA);
  expect(useMachineInvocations.getState().requests.at(-1)?.sessionId).toBe('ses_a');
  const firstInvocation = useMachineInvocations.getState().requests.at(-1)!;
  const second = invoke(scopeB);
  const secondInvocation = useMachineInvocations.getState().requests.at(-1)!;
  expect(secondInvocation.sessionId).toBe('ses_b');

  const action = captured.b.actions.find((entry) => entry.action.id === 'act');
  if (!action) throw new Error('Expected machine action');
  const item = { kind: 'message' as const, action: 'act', sessionId: 'ses_a', sessionTitle: 'A', directory: DIRECTORY, messageId: 'm1', role: 'assistant' as const, text: 'Hello' };
  const before = useMachineInvocations.getState().requests.length;
  await runGuestAction(action, item, t, undefined, scopeB);
  expect(useMachineInvocations.getState().requests.length).toBe(before);
  const running = runGuestAction(action, item, t, undefined, scopeA);
  const actionInvocation = useMachineInvocations.getState().requests.at(-1)!;
  expect(actionInvocation.sessionId).toBe('ses_a');
  actionInvocation.finish({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'action-result', id: actionInvocation.request.id, payload: { ok: true } });
  await running;

  await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_b' }));
  expect(firstInvocation.current()).toBe(true);
  await draw(<><Column slot="a" sessionId="ses_b" directory={DIRECTORY} /><Column slot="b" sessionId="ses_b" directory={DIRECTORY} /></>);
  expect(firstInvocation.current()).toBe(false);
  expect(secondInvocation.current()).toBe(true);
  firstInvocation.finish(null);
  secondInvocation.finish(null);
  expect(await first).toBeNull();
  expect(await second).toBeNull();
});

test('a start-session chip resolves its machine panel key or legacy raw id to the machine, never the local guest of that id', async () => {
  await draw(<Column slot="a" sessionId="ses_a" directory={DIRECTORY} />);
  await waitForMachineGuests();
  expect(machineGuestTargetOfProvider(`node:${NODE}:desk`, DIRECTORY)).toEqual({ nodeId: NODE, guestId: 'desk' });
  expect(machineGuestTargetOfProvider('desk', DIRECTORY)).toEqual({ nodeId: NODE, guestId: 'desk' });
  expect(machineGuestTargetOfProvider('desk', `/nodes/ffffffffffff/repo`)).toEqual({ nodeId: 'ffffffffffff', guestId: 'desk' });
  expect(machineGuestTargetOfProvider('node:ffffffffffff:desk', DIRECTORY)).toEqual({ nodeId: 'ffffffffffff', guestId: 'desk' });
  expect(machineGuestTargetOfProvider(`plugin:node:${NODE}:desk`, DIRECTORY)).toBeNull();
  expect(machineGuestTargetOfProvider('desk', WINDOW_DIRECTORY)).toBeNull();
});

const paneReadyFacts = (payload: HostReadyContext) => ({
  directory: payload.directory,
  session: payload.session ? { id: payload.session.id } : null,
  item: payload.item,
  surface: payload.surface,
});

type PaneProps = {
  pinnedDirectory?: string;
  pinnedSessionId?: string;
  panelOpen?: boolean;
  surface?: 'panel' | 'page';
  onDismiss?: () => void;
};
const mountMachinePane = async (initial: PaneProps) => {
  const container = document.body.appendChild(document.createElement('div'));
  const paneRoot = createRoot(container);
  const posted: HostMessage[] = [];
  const guestWindow = { postMessage: (message: HostMessage) => { posted.push(message); } };
  let props = initial;
  function Watch() {
    useMachineGuestsWatch(NODE);
    return null;
  }
  const render = async () => act(async () => paneRoot.render(
    <I18nProvider><ThemeSystemContext.Provider value={themeContext}><SyncRuntimeContext.Provider value={sync}>
      <Watch />
      <MachinePluginPane nodeId={NODE} guestId="desk" panelOpen={props.panelOpen ?? true} surface={props.surface} onDismiss={props.onDismiss} pinnedDirectory={props.pinnedDirectory} pinnedSessionId={props.pinnedSessionId} />
    </SyncRuntimeContext.Provider></ThemeSystemContext.Provider></I18nProvider>,
  ));
  await render();
  let frame: HTMLIFrameElement | null = null;
  for (let attempt = 0; attempt < 20 && !frame; attempt += 1) {
    frame = container.querySelector('iframe');
    if (!frame) await flush();
  }
  if (!frame) throw new Error('MachinePluginPane did not mount its frame');
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: guestWindow });
  await flush();
  const send = async (message: GuestMessage) => {
    const event = new dom.Event('message');
    Object.defineProperties(event, {
      data: { value: { message, clicked: false } },
      source: { value: guestWindow },
    });
    await act(async () => { dom.dispatchEvent(event); });
    await flush();
  };
  const hello = async () => {
    await send({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'hello' });
  };
  await hello();
  const ready = (): HostReadyContext => {
    for (let index = posted.length - 1; index >= 0; index -= 1) {
      const message = posted[index];
      if (message?.type === 'ready') return message.payload;
    }
    throw new Error('Frame received no ready message');
  };
  return {
    ready: () => paneReadyFacts(ready()),
    readyCount: () => posted.filter((message) => message.type === 'ready').length,
    frame: () => frame,
    hello,
    send,
    update: async (next: PaneProps, options?: { hello?: boolean }) => {
      props = { ...props, ...next };
      await render();
      await flush();
      if (options?.hello !== false) await hello();
    },
    unmount: async () => {
      await act(async () => paneRoot.unmount());
      container.remove();
    },
  };
};

const machineMode = () => machinePluginMode(NODE, 'desk');
const openMachineActionItem = (sessionId: string, directory: string, sessionTitle = sessionId) => ({
  kind: 'message' as const, action: 'openact', sessionId, sessionTitle, directory,
  messageId: 'm1', role: 'assistant' as const, text: 'Open it',
});

test('a non-background machine action from pinned A readies the real panel in B with A item, session and directory, and an ordinary reopen resets to B', async () => {
  const pinnedDirectory = `/nodes/${NODE}/pinned`;
  const visibleDirectory = `/nodes/${NODE}/window`;
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_pinned', session('ses_pinned', pinnedDirectory)],
    ['ses_window', session('ses_window', visibleDirectory)],
  ]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_window', currentSessionDirectory: visibleDirectory });
  setGuestScopePaths([visibleDirectory]);
  useUIStore.setState({ contextPanelByDirectory: {} });
  useGuestItemStore.setState({ pendingItemByGuest: {} });
  await draw(<Column slot="pinned" sessionId="ses_pinned" directory={pinnedDirectory} />);
  await waitForMachineGuests();
  const scope = captured.pinned.scope;
  const action = captured.pinned.actions.find((entry) => entry.action.id === 'openact');
  if (!scope || !action) throw new Error('Expected pinned scope and open action');
  const item = openMachineActionItem('ses_pinned', pinnedDirectory, 'Pinned');
  await act(async () => { await runGuestAction(action, item, t, undefined, scope); });
  expect(useSessionUIStore.getState().currentSessionId).toBe('ses_window');
  expect(useSessionUIStore.getState().currentSessionDirectory).toBe(visibleDirectory);
  expect(useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(pinnedDirectory)]).toBeUndefined();
  const panel = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(visibleDirectory)];
  const tab = panel?.tabs.find((entry) => entry.mode === `plugin:node:${NODE}:desk`);
  if (!tab) throw new Error('Expected visible panel tab');
  expect(tab.targetDirectory).toBe(pinnedDirectory);

  const pane = await mountMachinePane({ pinnedDirectory: tab.targetDirectory ?? undefined, pinnedSessionId: tab.targetSessionId ?? undefined });
  try {
    expect(pane.ready()).toEqual({
      directory: '/pinned',
      session: { id: 'ses_pinned' },
      item: { ...item, directory: '/pinned' },
      surface: 'panel',
    });
    expect(tab.targetSessionId).toBe('ses_pinned');

    expect(openGuestSurface({ mode: machineMode(), directory: visibleDirectory, supported: true })).toEqual({ ok: true });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_window');
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(visibleDirectory);
    const reopened = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(visibleDirectory)]
      ?.tabs.find((entry) => entry.mode === machineMode());
    expect(reopened).toMatchObject({ targetDirectory: null, targetSessionId: null });
    const sameFrame = pane.frame();
    const pushesBeforeReopen = pane.readyCount();
    await pane.update({ pinnedDirectory: reopened?.targetDirectory ?? undefined, pinnedSessionId: reopened?.targetSessionId ?? undefined }, { hello: false });
    expect(pane.frame()).toBe(sameFrame);
    expect(pane.readyCount()).toBeGreaterThan(pushesBeforeReopen);
    expect(pane.ready()).toEqual({
      directory: '/window',
      session: { id: 'ses_window' },
      item: null,
      surface: 'panel',
    });
  } finally {
    await pane.unmount();
  }
});

test('two sessions of one folder stay bound to the source session until an ordinary reopen, and closing the origin chat never substitutes the window session', async () => {
  const sharedDirectory = `/nodes/${NODE}/shared`;
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_one', session('ses_one', sharedDirectory)],
    ['ses_two', session('ses_two', sharedDirectory)],
  ]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_two', currentSessionDirectory: sharedDirectory });
  setGuestScopePaths([sharedDirectory]);
  useUIStore.setState({ contextPanelByDirectory: {} });
  useGuestItemStore.setState({ pendingItemByGuest: {} });
  await draw(<Column slot="pinned" sessionId="ses_one" directory={sharedDirectory} />);
  await waitForMachineGuests();
  const scope = captured.pinned.scope;
  const action = captured.pinned.actions.find((entry) => entry.action.id === 'openact');
  if (!scope || !action) throw new Error('Expected pinned scope and open action');
  const item = openMachineActionItem('ses_one', sharedDirectory, 'One');
  await act(async () => { await runGuestAction(action, item, t, undefined, scope); });
  const tab = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(sharedDirectory)]
    ?.tabs.find((entry) => entry.mode === machineMode());
  if (!tab) throw new Error('Expected visible panel tab');
  expect(tab.targetDirectory).toBeNull();

  const pane = await mountMachinePane({ pinnedSessionId: tab.targetSessionId ?? undefined });
  try {
    expect(pane.ready()).toEqual({
      directory: '/shared',
      session: { id: 'ses_one' },
      item: { ...item, directory: '/shared' },
      surface: 'panel',
    });
    expect(tab.targetSessionId).toBe('ses_one');

    // Closing the origin chat keeps the panel on its source session; deleting that session yields no session, never the window's.
    await draw(<></>);
    await pane.update({ pinnedSessionId: 'ses_one' });
    expect(pane.ready()).toMatchObject({ directory: '/shared', session: { id: 'ses_one' } });
    await act(async () => useGlobalSessionsStore.setState({ entityById: new Map([
      ['ses_two', session('ses_two', sharedDirectory)],
    ]) }));
    await pane.update({ pinnedSessionId: 'ses_one' });
    expect(pane.ready()).toEqual({ directory: '/shared', session: null, item: { ...item, directory: '/shared' }, surface: 'panel' });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_two');

    expect(openGuestSurface({ mode: machineMode(), directory: sharedDirectory, supported: true })).toEqual({ ok: true });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_two');
    const reopened = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(sharedDirectory)]
      ?.tabs.find((entry) => entry.mode === machineMode());
    expect(reopened).toMatchObject({ targetDirectory: null, targetSessionId: null });
    const sameFrame = pane.frame();
    const pushesBeforeReopen = pane.readyCount();
    await pane.update({ pinnedSessionId: reopened?.targetSessionId ?? undefined }, { hello: false });
    expect(pane.frame()).toBe(sameFrame);
    expect(pane.readyCount()).toBeGreaterThan(pushesBeforeReopen);
    expect(pane.ready()).toEqual({ directory: '/shared', session: { id: 'ses_two' }, item: null, surface: 'panel' });
  } finally {
    await pane.unmount();
  }
});

test('ordinary open on the visible panel resets a pinned binding and drops its undelivered item before the real pane mounts', async () => {
  const pinnedDirectory = `/nodes/${NODE}/pinned`;
  const visibleDirectory = `/nodes/${NODE}/window`;
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_pinned', session('ses_pinned', pinnedDirectory)],
    ['ses_window', session('ses_window', visibleDirectory)],
  ]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_window', currentSessionDirectory: visibleDirectory });
  setGuestScopePaths([visibleDirectory]);
  useUIStore.setState({ contextPanelByDirectory: {} });
  useGuestItemStore.setState({ pendingItemByGuest: {} });
  await draw(<Column slot="pinned" sessionId="ses_pinned" directory={pinnedDirectory} />);
  await waitForMachineGuests();
  const scope = captured.pinned.scope;
  const action = captured.pinned.actions.find((entry) => entry.action.id === 'openact');
  if (!scope || !action) throw new Error('Expected pinned scope and open action');
  await act(async () => { await runGuestAction(action, openMachineActionItem('ses_pinned', pinnedDirectory), t, undefined, scope); });
  expect(useGuestItemStore.getState().pendingItemByGuest[`node:${NODE}:desk`]?.item).toMatchObject({ sessionId: 'ses_pinned' });

  expect(openGuestSurface({ mode: machineMode(), directory: visibleDirectory, supported: true })).toEqual({ ok: true });
  expect(useSessionUIStore.getState().currentSessionId).toBe('ses_window');
  const tab = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(visibleDirectory)]
    ?.tabs.find((entry) => entry.mode === machineMode());
  expect(tab).toMatchObject({ targetDirectory: null, targetSessionId: null });
  expect(useGuestItemStore.getState().pendingItemByGuest[`node:${NODE}:desk`]).toBeUndefined();

  const pane = await mountMachinePane({ pinnedDirectory: tab?.targetDirectory ?? undefined, pinnedSessionId: tab?.targetSessionId ?? undefined });
  try {
    expect(pane.ready()).toEqual({ directory: '/window', session: { id: 'ses_window' }, item: null, surface: 'panel' });
  } finally {
    await pane.unmount();
  }
});

test('ordinary open on a hidden panel resets a pinned binding and drops its undelivered item before the real pane mounts', async () => {
  const pinnedDirectory = `/nodes/${NODE}/pinned`;
  const visibleDirectory = `/nodes/${NODE}/window`;
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_pinned', session('ses_pinned', pinnedDirectory)],
    ['ses_window', session('ses_window', visibleDirectory)],
  ]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_window', currentSessionDirectory: visibleDirectory });
  setGuestScopePaths([visibleDirectory]);
  useUIStore.setState({ contextPanelByDirectory: {} });
  useGuestItemStore.setState({ pendingItemByGuest: {} });
  await draw(<Column slot="pinned" sessionId="ses_pinned" directory={pinnedDirectory} />);
  await waitForMachineGuests();
  const scope = captured.pinned.scope;
  const action = captured.pinned.actions.find((entry) => entry.action.id === 'openact');
  if (!scope || !action) throw new Error('Expected pinned scope and open action');
  await act(async () => { await runGuestAction(action, openMachineActionItem('ses_pinned', pinnedDirectory), t, undefined, scope); });
  const directoryKey = normalizeContextPanelDirectoryKey(visibleDirectory);
  expect(useGuestItemStore.getState().pendingItemByGuest[`node:${NODE}:desk`]?.item).toMatchObject({ sessionId: 'ses_pinned' });

  await act(async () => useUIStore.getState().closeContextZone(directoryKey, zoneOfMode(useUIStore.getState().contextSurfaceZones, machineMode())));
  expect(useUIStore.getState().contextPanelByDirectory[directoryKey]?.tabs.find((entry) => entry.mode === machineMode()))
    .toMatchObject({ targetDirectory: pinnedDirectory });
  expect(openGuestSurface({ mode: machineMode(), directory: visibleDirectory, supported: true })).toEqual({ ok: true });
  expect(useSessionUIStore.getState().currentSessionId).toBe('ses_window');
  const tab = useUIStore.getState().contextPanelByDirectory[directoryKey]?.tabs.find((entry) => entry.mode === machineMode());
  expect(tab).toMatchObject({ targetDirectory: null, targetSessionId: null });
  expect(useGuestItemStore.getState().pendingItemByGuest[`node:${NODE}:desk`]).toBeUndefined();

  const pane = await mountMachinePane({ pinnedDirectory: tab?.targetDirectory ?? undefined, pinnedSessionId: tab?.targetSessionId ?? undefined });
  try {
    expect(pane.ready()).toEqual({ directory: '/window', session: { id: 'ses_window' }, item: null, surface: 'panel' });
  } finally {
    await pane.unmount();
  }
});

test('a machine full-screen page loads its page entry, reports the page surface, and closes itself', async () => {
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_page', session('ses_page', DIRECTORY)],
  ]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_page', currentSessionDirectory: DIRECTORY });
  setGuestScopePaths([DIRECTORY]);
  const before = machineFiles.length;
  let dismissed = 0;
  const pane = await mountMachinePane({ surface: 'page', onDismiss: () => { dismissed += 1; } });
  try {
    expect(pane.ready()).toEqual({
      directory: '/repo',
      session: { id: 'ses_page' },
      item: null,
      surface: 'page',
    });
    expect(machineFiles.slice(before)).toContain(JSON.stringify({ path: 'machine-page.html' }));
    await pane.send({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'close', id: 'close-page' });
    expect(dismissed).toBe(1);
  } finally {
    await pane.unmount();
  }
});

test('a machine full-screen page unmounts behind a host modal and returns after the modal closes', async () => {
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_page', session('ses_page', DIRECTORY)],
  ]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_page', currentSessionDirectory: DIRECTORY });
  setGuestScopePaths([DIRECTORY]);
  const { Dialog } = await import('@base-ui/react/dialog');
  const page = { id: `node:${NODE}:desk`, label: 'Desk · Shop', icon: 'apps' as const, iconSrc: null, machine: { nodeId: NODE, guestId: 'desk' } };
  const container = document.body.appendChild(document.createElement('div'));
  const pageRoot = createRoot(container);
  let modalOpen = false;
  function Watch() {
    useMachineGuestsWatch(NODE);
    return null;
  }
  function View() {
    return (
      <I18nProvider><ThemeSystemContext.Provider value={themeContext}><SyncRuntimeContext.Provider value={sync}>
        <Watch />
        <React.Suspense fallback={null}>
          <GuestPagePane page={page} onDismiss={() => {}} />
        </React.Suspense>
        {modalOpen ? (
          <Dialog.Root open>
            <Dialog.Portal>
              <Dialog.Backdrop />
              <Dialog.Popup aria-label="Host modal">
                <Dialog.Title>Host modal</Dialog.Title>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        ) : null}
      </SyncRuntimeContext.Provider></ThemeSystemContext.Provider></I18nProvider>
    );
  }
  const render = async () => act(async () => pageRoot.render(<View />));
  const until = async (check: () => boolean) => {
    for (let round = 0; round < 50 && !check(); round += 1) await flush();
    expect(check()).toBe(true);
  };
  try {
    await render();
    await until(() => container.querySelector('iframe') !== null);
    modalOpen = true;
    await render();
    await flush();
    expect(container.querySelector('iframe')).toBeNull();
    modalOpen = false;
    await render();
    await flush();
    await until(() => container.querySelector('iframe') !== null);
  } finally {
    await act(async () => pageRoot.unmount());
    container.remove();
  }
});

test('a machine draft invocation belongs to its workDraftId after the window draft moves on', async () => {
  useSessionUIStore.setState({
    currentSessionId: null, currentSessionDirectory: null,
    newSessionDraft: { ...previousDraft, open: true, target: 'project', directoryOverride: DIRECTORY, workDraftId: 'draft-a' },
  });
  await draw(<Column slot="draft" sessionId={null} directory={null} pinned={false} />);
  await waitForMachineGuests();
  const scope = captured.draft.scope;
  if (!scope) throw new Error('Expected draft scope');
  expect(scope.workDraftId).toBe('draft-a');
  const reply = invokeMachineGuest(NODE, 'desk', { type: 'resolve', payload: { command: 'task', args: '' } }, scope);
  const invocation = useMachineInvocations.getState().requests.at(-1)!;
  expect([invocation.sessionId, invocation.directory]).toEqual([null, DIRECTORY]);
  await act(async () => useSessionUIStore.setState({
    newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, workDraftId: 'draft-b' },
  }));
  expect(invocation.current()).toBe(false);
  invocation.finish(null);
  expect(await reply).toBeNull();
  expect(await invokeMachineGuest(NODE, 'desk', { type: 'resolve', payload: { command: 'task', args: '' } }, scope)).toBeNull();
});
