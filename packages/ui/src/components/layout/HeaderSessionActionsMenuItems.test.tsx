import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { Session } from '@/lib/opencode/model';
import type { SessionMenuSlots } from '@/components/session/sidebar/sessions/sessionMenuSlots';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({ window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator, localStorage: browser.localStorage, Element: browser.Element, HTMLElement: browser.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}

const sync = await import('@/sync/use-sync');
mock.module('@/sync/use-sync', () => ({
  ...sync,
  useSessionMessageRecordsForExport: () => async () => [],
}));
mock.module('@/components/session/SessionAiRenameMenuItem', () => ({ SessionAiRenameMenuItem: () => null }));
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { toast } = await import('@/components/ui');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useUIStore } = await import('@/stores/useUIStore');
const { formatShortcutForDisplay } = await import('@/lib/shortcuts');
const { parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
const { closeMachineWorkDialog, useMachineWorkDialogs } = await import('@/components/machine-work/machineWorkDialogState');
const { HeaderSessionActionsMenuItems } = await import('./HeaderSessionActionsMenuItems');
const { registerRuntimeAPIs } = await import('@/contexts/runtimeAPIRegistry');
const { opencodeClient } = await import('@/lib/opencode/client');
const { ChildStoreManager } = await import('@/sync/child-store');
const { setActionRefs } = await import('@/sync/session-actions');
const sessionRoutes = await import('@/sync/session-archive-batch');
const initialSessions = useGlobalSessionsStore.getState();
const initialUI = useSessionUIStore.getState();
const initialShortcutOverrides = useUIStore.getState().shortcutOverrides;
const Passthrough = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
const slots: SessionMenuSlots = {
  Item: (props: React.ComponentProps<'button'>) => <button type="button" {...props} />,
  Separator: () => <hr />,
  Sub: Passthrough,
  SubTrigger: Passthrough,
  SubContent: () => null,
};
const noop = () => undefined;
const session = (id: string, archived?: number): Session => ({
  id, title: id, directory: '/workspace', projectID: 'project', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1, archived },
});
let root: Root;
let archiveRequests: number;
let restoreRequests: string[];
const successMessages: React.ReactNode[] = [];
const errorMessages: React.ReactNode[] = [];
const successToast = spyOn(toast, 'success').mockImplementation((message) => successMessages.push(message));
const errorToast = spyOn(toast, 'error').mockImplementation((message) => errorMessages.push(message));

beforeEach(() => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  archiveRequests = 0;
  restoreRequests = [];
  successMessages.length = 0;
  errorMessages.length = 0;
  useSessionUIStore.setState({
    currentSessionId: 'another-session',
    unarchiveSession: async (id) => {
      restoreRequests.push(id);
      useGlobalSessionsStore.getState().upsertSession(session(id, 0));
      return true;
    },
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  useGlobalSessionsStore.setState(initialSessions);
  useSessionUIStore.setState(initialUI);
  useUIStore.setState({ shortcutOverrides: initialShortcutOverrides });
  document.body.replaceChildren();
});

afterAll(async () => {
  successToast.mockRestore();
  errorToast.mockRestore();
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const renderMenu = async (menuSlots = slots) => {
  await act(async () => root.render(
    <I18nProvider>
      <HeaderSessionActionsMenuItems
        sessionId="target"
        open={false}
        slots={menuSlots}
        onRename={noop}
        onExport={noop}
        onMoveSession={noop}
        onArchive={() => { archiveRequests += 1; }}
        onDelete={noop}
      />
    </I18nProvider>,
  ));
};

test('lists machines under Move to and opens setup only when the project is missing', async () => {
  const here = '0123456789ab';
  const missing = '0123456789ac';
  const marks = parseNodeMarks([
    { id: here, name: 'Studio', reach: 'online', state: 'complete', projects: [{ directory: `/nodes/${here}/repo`, path: '/repo', hubProjectDirectory: '/workspace' }] },
    { id: missing, name: 'Workshop', reach: 'online', state: 'complete' },
  ]);
  if (!marks) throw new Error('Missing machine marks');
  const previousNodes = useNodesStore.getState();
  useGlobalSessionsStore.getState().upsertSession(session('target'));
  useNodesStore.getState().applyMarks(marks);
  const moveSlots: SessionMenuSlots = {
    ...slots,
    Sub: ({ children }: React.PropsWithChildren) => <div data-submenu>{children}</div>,
    SubTrigger: (props: React.ComponentProps<'button'>) => <button type="button" {...props} />,
    SubContent: (props: React.ComponentProps<'div'>) => <div {...props} />,
  };
  try {
    await renderMenu(moveSlots);
    const move = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Move to');
    const machines = move?.closest('[data-submenu]')?.querySelector('[role="group"][aria-label="Other machines"]');
    const rows = [...(machines?.querySelectorAll('button') ?? [])];
    expect(rows.map((row) => row.textContent)).toEqual(['Studio', 'Workshopproject not there yet']);
    expect(document.body.textContent).not.toContain('Move to a machine');
    await act(async () => rows[0]?.click());
    expect(useMachineWorkDialogs.getState().open).toMatchObject({ kind: 'move-session', machineId: here, sessionId: 'target' });
    await act(async () => rows[1]?.click());
    expect(useMachineWorkDialogs.getState().open).toMatchObject({ kind: 'use-project', directory: '/workspace', machineId: missing, next: { kind: 'move', sessionId: 'target' } });
    await act(async () => {
      const remote = session('target');
      useGlobalSessionsStore.getState().upsertSession({ ...remote, directory: `/nodes/${here}/repo`, time: { ...remote.time, updated: 2 } });
    });
    const targets = [...document.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Other machines"] button')];
    expect(targets.map((row) => row.textContent)).toEqual(['This computer', 'Workshop']);
    await act(async () => targets[0]?.click());
    expect(useMachineWorkDialogs.getState().open).toMatchObject({ kind: 'move-session', source: here, machineId: 'local', sessionId: 'target' });
  } finally {
    await act(async () => {
      closeMachineWorkDialog();
      useNodesStore.setState(previousNodes);
    });
  }
});

// The archive item is the one before Delete; it reads Archive or Restore.
const retentionButton = (): HTMLButtonElement | null => [...document.querySelectorAll('button')]
  .find((button) => /^(Archive|Restore)/.test(button.textContent ?? '')) ?? null;

const renderMenuItem = async () => {
  await renderMenu();
  const button = retentionButton();
  if (!button) throw new Error('Archive menu item missing');
  return button;
};

test('archive hint follows rebindings and appears only for the current active session', async () => {
  useGlobalSessionsStore.getState().upsertSession(session('target'));
  useSessionUIStore.setState({ currentSessionId: 'target' });
  useUIStore.setState({ shortcutOverrides: { archive_current_session: 'mod+shift+x' } });
  const button = await renderMenuItem();
  expect(button.querySelector('span')?.textContent).toBe(formatShortcutForDisplay('mod+shift+x'));
  await act(async () => useUIStore.setState({ shortcutOverrides: { archive_current_session: 'alt+a' } }));
  expect(button.querySelector('span')?.textContent).toBe(formatShortcutForDisplay('alt+a'));
  await act(async () => useUIStore.setState({ shortcutOverrides: { archive_current_session: '__unassigned__' } }));
  expect(button.textContent).toBe('Archive');
  expect(button.querySelector('span')).toBeNull();
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'another-session' }));
  expect(button.textContent).toBe('Archive');
  await act(async () => {
    useSessionUIStore.setState({ currentSessionId: 'target' });
    useGlobalSessionsStore.getState().upsertSession(session('target', 2));
  });
  expect(retentionButton()?.textContent).toBe('Restore');
});

for (const archived of [undefined, 0]) {
  test(`active sessions with archive timestamp ${archived} keep archive confirmation`, async () => {
    useGlobalSessionsStore.getState().upsertSession(session('target', archived));
    const button = await renderMenuItem();
    expect(button.textContent).toBe('Archive');
    expect(button.querySelector('use')?.getAttribute('href')).toBe('#oc-inbox-archive');
    await act(async () => button.click());
    expect(archiveRequests).toBe(1);
    expect(restoreRequests).toEqual([]);
  });
}

test('restores the menu session, including an inactive tab, and reacts to archive changes', async () => {
  useGlobalSessionsStore.getState().upsertSession(session('target', 2));
  const button = await renderMenuItem();
  expect(button.textContent).toBe('Restore');
  expect(button.querySelector('use')?.getAttribute('href')).toBe('#oc-inbox-unarchive');
  await act(async () => button.click());
  expect(restoreRequests).toEqual(['target']);
  expect(archiveRequests).toBe(0);
  expect(useSessionUIStore.getState().currentSessionId).toBe('another-session');
  expect(successMessages).toEqual(['Session restored']);
  expect(errorMessages).toEqual([]);
  expect(retentionButton()?.textContent).toBe('Archive');
  await act(async () => useGlobalSessionsStore.getState().upsertSession(session('target', 3)));
  expect(retentionButton()?.textContent).toBe('Restore');
});

test('waits for confirmation and leaves a failed restore available for retry', async () => {
  useGlobalSessionsStore.getState().upsertSession(session('target', 2));
  let failRestore: (() => void) | undefined;
  useSessionUIStore.setState({
    unarchiveSession: (id) => {
      restoreRequests.push(id);
      return new Promise<boolean>((resolve) => { failRestore = () => resolve(false); });
    },
  });
  const button = await renderMenuItem();
  await act(async () => button.click());
  expect(button.textContent).toBe('Restore');
  expect(successMessages).toEqual([]);
  expect(errorMessages).toEqual([]);
  await act(async () => failRestore?.());
  expect(restoreRequests).toEqual(['target']);
  expect(archiveRequests).toBe(0);
  expect(errorMessages).toEqual(['Failed to restore session']);
  expect(successMessages).toEqual([]);
  expect(useGlobalSessionsStore.getState().entityById.get('target')?.time.archived).toBe(2);
  expect(button.textContent).toBe('Restore');
});

test('offers no restore for an archived subsession whose parent is archived or unknown', async () => {
  useGlobalSessionsStore.getState().upsertSession({ ...session('target', 2), parentID: 'parent' });
  await renderMenu();
  expect(retentionButton()).toBeNull();
  await act(async () => { useGlobalSessionsStore.getState().upsertSession(session('parent', 3)); });
  expect(retentionButton()).toBeNull();
});

test('offers restore for an archived subsession whose parent is active', async () => {
  useGlobalSessionsStore.getState().upsertSession(session('parent', 0));
  useGlobalSessionsStore.getState().upsertSession({ ...session('target', 2), parentID: 'parent' });
  await renderMenu();
  expect(retentionButton()?.textContent).toBe('Restore');
});

test('removes worker-only rules and the kept /btw marker from the copy and opens it in a VS Code editor tab', async () => {
  const commands: unknown[][] = [];
  const stores = new ChildStoreManager();
  const deny = (action: string) => ({ action, resource: '*', effect: 'deny' as const });
  const copy = { ...session('copy'), permissions: [deny('question'), deny('edit')], metadata: { openchamber: { btwPromoted: true } } };
  const setPermissions = spyOn(opencodeClient, 'setSessionPermissions').mockResolvedValue();
  const rename = spyOn(opencodeClient, 'renameSession').mockResolvedValue();
  const updateMetadata = spyOn(sessionRoutes, 'requestSessionMetadataUpdate').mockResolvedValue({ outcome: 'updated', metadata: {} });
  const spies = [setPermissions, rename, updateMetadata, spyOn(opencodeClient, 'forkSession').mockResolvedValue(copy), spyOn(opencodeClient, 'getSession').mockResolvedValue(copy)];
  stores.ensureChild('/workspace', { bootstrap: false }).setState({ message: { target: [
    { id: 'reply', role: 'assistant', sessionID: 'target', agent: 'build', providerID: 'fixture', modelID: 'model', time: { created: 1, completed: 2 }, finish: 'stop' },
  ] } });
  setActionRefs(stores, () => '/workspace');
  useGlobalSessionsStore.getState().upsertSession({ ...session('target'), parentID: 'parent' });
  Object.assign(browser, { __VSCODE_CONFIG__: { viewMode: 'sidebar', sessionTabs: true } });
  // SAFETY: opening the copy reads only the command runner.
  registerRuntimeAPIs({ vscode: { executeCommand: async (...args) => { commands.push(args); } } } as RuntimeAPIs);
  try {
    await renderMenu();
    await act(async () => [...document.querySelectorAll('button')].find((button) => button.textContent === 'Continue as its own session')?.click());
    expect(commands).toEqual([['openchamber.openSessionInEditor', 'copy', 'target']]);
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    expect(rename.mock.calls).toEqual([['copy', 'target', '/workspace']]);
    expect(setPermissions.mock.calls).toEqual([['copy', [deny('edit')], '/workspace']]);
    expect(updateMetadata.mock.calls).toEqual([['copy', { openchamber: { btwPromoted: null } }, '/workspace']]);
  } finally {
    for (const spy of spies) spy.mockRestore();
    registerRuntimeAPIs(null);
    Reflect.deleteProperty(browser, '__VSCODE_CONFIG__');
  }
});
