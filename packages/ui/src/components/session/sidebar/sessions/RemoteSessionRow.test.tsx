import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { I18nProvider } from '@/lib/i18n';
import { parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { subscribeSessionAdmission } from '@/sync/session-admission';
import { applySessionEventToGlobalSessions } from '@/sync/session-event-router';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { RemoteSessionRow } from './RemoteSessionRow';

const machine = { id: '0123456789ab', name: 'Laptop', serverId: 'laptop-id', state: 'complete' };
const machineRoot = `/nodes/${machine.id}`;
const localDirectory = '/local-project';
const remoteDirectory = `${machineRoot}/remote-project`;
const remote = { id: 'ses_remote', title: 'Reported title', machineName: machine.name, serverId: machine.serverId, pin: null };
const session = (directory: string, title: string): Session => ({
  id: remote.id, directory, title, projectID: 'project', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

let window: Window;
let root: Root;
let host: HTMLElement;
const globals = new Map<string, PropertyDescriptor | undefined>();
const originalUI = useSessionUIStore.getState();
const originalSessions = useGlobalSessionsStore.getState();
const originalProjects = useProjectsStore.getState();
const originalDirectory = opencodeClient.getDirectory();

beforeEach(() => {
  window = new Window({ url: 'http://localhost/' });
  for (const [key, value] of Object.entries({ window, document: window.document, CustomEvent: window.CustomEvent, Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  useNodesStore.getState().applyMarks(parseNodeMarks([{ ...machine, reach: 'online' }]) ?? []);
  useProjectsStore.setState({ projects: [] });
  opencodeClient.setDirectory(localDirectory);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useNodesStore.getState().resetForRuntimeSwitch();
  useSessionUIStore.setState(originalUI);
  useGlobalSessionsStore.setState(originalSessions);
  useProjectsStore.setState(originalProjects);
  opencodeClient.setDirectory(originalDirectory ?? undefined);
  for (const [key, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  await window.close();
});

const renderRow = async (onOpened: () => void, renderSession?: () => string) => {
  await act(async () => root.render(<I18nProvider><RemoteSessionRow row={{ key: remote.id, kind: 'remote-session', remote, depth: 0, mixed: false, estimateSize: 32 }} onOpened={onOpened} renderRow={renderSession} /></I18nProvider>));
  const row = host.querySelector<HTMLElement>('[role="button"]');
  if (!row) throw new Error('Missing remote session row');
  return row;
};

test('opens a remote row on its machine and closes only after navigation succeeds', async () => {
  const local = session(localDirectory, 'Same id on this machine');
  const away = session(remoteDirectory, 'On the laptop');
  useGlobalSessionsStore.setState({ entityById: new Map(), activeSessions: [], hasLoaded: true, status: 'ready' });
  let finish: (session: Session) => void = () => {};
  const request = new Promise<Session>((resolve) => { finish = resolve; });
  const lookup = spyOn(opencodeClient, 'getSession').mockRejectedValueOnce(new Error('Machine disconnected')).mockImplementationOnce(() => request);
  const close = mock(() => {});
  const stopAdmission = subscribeSessionAdmission();
  try {
    const row = await renderRow(close);
    await act(async () => row.click());
    expect(close).not.toHaveBeenCalled();
    await act(async () => useGlobalSessionsStore.setState({ entityById: new Map([[local.id, local]]), activeSessions: [local] }));
    await act(async () => row.click());
    expect(lookup.mock.calls).toEqual([[remote.id, machineRoot], [remote.id, machineRoot]]);
    expect(close).not.toHaveBeenCalled();
    await act(async () => finish(away));
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(remoteDirectory);
    expect(useSessionUIStore.getState().getDirectoryForSession(remote.id)).toBe(remoteDirectory);
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    stopAdmission();
    lookup.mockRestore();
  }
});

test('an unlisted machine row keeps the session title fetched by its click', async () => {
  const lookup = spyOn(opencodeClient, 'getSession').mockResolvedValue(session(remoteDirectory, 'Latest title'));
  try {
    const row = await renderRow(() => {});
    await act(async () => row.click());
    expect(row.textContent).toContain('Latest title');
  } finally {
    lookup.mockRestore();
  }
});

test('an archive on the machine wins over both the pin preview and a pending click', async () => {
  let finish!: (session: Session) => void;
  const request = new Promise<Session>((resolve) => { finish = resolve; });
  const lookup = spyOn(opencodeClient, 'getSession').mockImplementation(() => request);
  const opened = mock(() => {});
  try {
    const row = await renderRow(opened, () => 'Active session');
    await act(async () => row.click());
    await act(async () => {
      applySessionEventToGlobalSessions({ type: 'session.patched', properties: { sessionID: remote.id, patch: { time: { archived: 2 } } } });
      finish(session(remoteDirectory, 'Before archive'));
    });
    expect(opened).not.toHaveBeenCalled();
    expect(useGlobalSessionsStore.getState().activeSessions.some((entry) => entry.id === remote.id)).toBe(false);
  } finally {
    lookup.mockRestore();
  }
});

test('selects a listed machine session without waiting for another lookup', async () => {
  const cached = session(remoteDirectory, 'Latest cached title');
  useGlobalSessionsStore.setState({ entityById: new Map([[cached.id, cached]]) });
  const lookup = spyOn(opencodeClient, 'getSession').mockRejectedValue(new Error('unexpected lookup'));
  const close = mock(() => {});
  try {
    const row = await renderRow(close);
    await act(async () => row.click());
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(remoteDirectory);
    expect(close).toHaveBeenCalledTimes(1);
    expect(lookup).not.toHaveBeenCalled();
  } finally {
    lookup.mockRestore();
  }
});

test('keeps the cached title when a machine disconnects and disables opening', async () => {
  const cached = session(remoteDirectory, 'Latest cached title');
  useGlobalSessionsStore.setState({ entityById: new Map([[cached.id, cached]]) });
  const close = mock(() => {});
  const row = await renderRow(close);
  expect(row.getAttribute('aria-disabled')).toBe('false');
  // A reachable row names its machine only on the server icon.
  expect(row.querySelector('[aria-label="Machine: Laptop"]')).not.toBeNull();
  expect(row.textContent).not.toContain(machine.name);
  await act(async () => useNodesStore.getState().noteStream(machine.id, 'disconnected'));
  expect(row.textContent).toContain(cached.title);
  expect(row.textContent).toContain(machine.name);
  expect(row.getAttribute('aria-disabled')).toBe('true');
  await act(async () => row.click());
  expect(close).not.toHaveBeenCalled();
});
