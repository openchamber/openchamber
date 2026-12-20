import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import { GUEST_REQUEST_TIMEOUT_MS, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from '@openchamber/sdk';
import { Window } from 'happy-dom';

const NODE = 'a1b2c3d4e5f6';
const DIRECTORY = `/nodes/${NODE}/repo`;

class EventSourceFixture {
  static CLOSED = 2;
  static last: EventSourceFixture | null = null;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.last = this; }
  close() { this.readyState = EventSourceFixture.CLOSED; }
}

const dom = new Window({ url: 'http://machine.test' });
let pressed = false;
Object.defineProperty(dom.navigator, 'userActivation', { configurable: true, get: () => ({ isActive: pressed }) });
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, DOMParser: dom.DOMParser,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

const machineGuest = (extra: { entry?: string } = {}) => ({
  id: 'desk', name: 'Desk', icon: 'apps', version: '1.0.0', entry: 'machine.html', capabilities: { requested: [], granted: [] }, ...extra,
});
let machineGuests: Array<ReturnType<typeof machineGuest>> = [];
spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
  const address = input instanceof Request ? input.url : input;
  if (new URL(address, 'http://machine.test').pathname.endsWith('/guests')) return Response.json({ guests: machineGuests });
  return new Promise<Response>(() => undefined);
});

const { createRoot } = await import('react-dom/client');
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { useMachineGuestsWatch } = await import('./machine-store');
const { useGuestsStore } = await import('./store');
const { parseGuestCatalogJson } = await import('./parse');
const { setGuestScopePaths } = await import('./folders');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { invokeMachineGuest, useMachineInvocations } = await import('./machine-invocation');
const { runGuestAction } = await import('./run-action');

const session = (id: string, directory: string) => ({
  id, projectID: 'proj_1', directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
const markNode = (reach: 'online' | 'unreachable') => act(async () => applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach, projects: [] }])));
const select = (sessionId: string | null) => useSessionUIStore.setState({ currentSessionId: sessionId });
const seedSessions = (...sessions: Array<ReturnType<typeof session>>) => useGlobalSessionsStore.setState({ entityById: new Map(sessions.map((entry) => [entry.id, entry])) });

function Watch() {
  useMachineGuestsWatch(NODE);
  return null;
}
const root = createRoot(document.body.appendChild(document.createElement('div')));
const listGuests = async (guests: Array<ReturnType<typeof machineGuest>>) => {
  machineGuests = guests;
  await act(async () => EventSourceFixture.last?.onmessage?.({ data: JSON.stringify({ type: 'openchamber:node-guests-changed', properties: { nodeId: NODE } }) }));
};
const invoke = () => invokeMachineGuest(NODE, 'desk', { type: 'resolve', payload: { command: 'task', args: '' } });
const waiting = () => useMachineInvocations.getState().requests;

let clock = 0;
let spy: { mockRestore(): void };
beforeEach(async () => {
  clock = 1_000;
  pressed = false;
  spy = spyOn(performance, 'now').mockImplementation(() => clock);
  await markNode('online');
  setGuestScopePaths([DIRECTORY]);
  seedSessions(session('ses_1', DIRECTORY));
  select('ses_1');
  useMachineInvocations.setState({ requests: [] });
  await act(async () => root.render(<Watch />));
  await listGuests([machineGuest()]);
});
afterEach(() => {
  spy.mockRestore();
  jest.useRealTimers();
});
afterAll(async () => {
  await act(async () => root.unmount());
  await dom.happyDOM.close();
});

test('a hub extension with the same id is never called for a machine', async () => {
  const hub = parseGuestCatalogJson(JSON.stringify({ guests: [machineGuest({ entry: 'hub.html' })] }))?.guests ?? [];
  useGuestsStore.setState({ guests: hub });
  await listGuests([]);
  expect(await invoke()).toBeNull();
  expect(waiting()).toHaveLength(0);

  await listGuests([machineGuest()]);
  const reply = invoke();
  expect(waiting().map((request) => request.entry)).toEqual(['machine.html']);
  waiting()[0].finish(null);
  await reply;
  useGuestsStore.setState({ guests: [] });
});

test('file actions hand the extension a path on its own machine', async () => {
  const action = { id: 'inspect', label: 'Inspect', where: 'file', mode: 'background' } as const;
  const guest = { ...machineGuest(), actions: [action] };
  await listGuests([guest]);
  const done = runGuestAction({ guest, nodeId: NODE, action, icon: 'window' }, {
    action: action.id, kind: 'file', directory: DIRECTORY, path: `${DIRECTORY}/src/file.ts`, isDirectory: false,
  }, (key) => key);
  const invocation = waiting()[0];
  try {
    expect(invocation.take()).toMatchObject({ type: 'action', payload: { directory: '/repo', path: '/repo/src/file.ts' } });
  } finally {
    invocation.finish({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'action-result', id: invocation.request.id, payload: { ok: true } });
    await done;
  }
});

test('a machine that is not online, or a session that is not its own, is never asked', async () => {
  seedSessions(session('ses_1', '/home/me/repo'));
  expect(await invoke()).toBeNull();
  seedSessions(session('ses_1', DIRECTORY));
  select(null);
  expect(await invoke()).toBeNull();
  select('ses_1');
  await markNode('unreachable');
  expect(await invoke()).toBeNull();
  expect(waiting()).toHaveLength(0);
});

test('a write starts once per press, after delivery, and soon after it', async () => {
  const begin = (withPress: boolean) => {
    pressed = withPress;
    const reply = invoke();
    pressed = false;
    return { invocation: waiting()[0], reply };
  };

  const none = begin(false);
  expect(none.invocation.take()).not.toBeNull();
  expect(none.invocation.takeStart()).toBe(false);
  none.invocation.finish(null);
  await none.reply;

  const early = begin(true);
  expect(early.invocation.takeStart()).toBe(false);
  expect(early.invocation.take()).not.toBeNull();
  expect(early.invocation.take()).toBeNull();
  expect(early.invocation.takeStart()).toBe(true);
  expect(early.invocation.takeStart()).toBe(false);
  early.invocation.finish(null);
  await early.reply;

  const late = begin(true);
  late.invocation.take();
  clock += 5_001;
  expect(late.invocation.takeStart()).toBe(false);
  late.invocation.finish(null);
  await late.reply;
});

test('a reply for a chat, session or machine that has moved on is dropped', async () => {
  const answer = (id: string) => ({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'resolve-result', id, payload: { item: null } }) as const;
  const asked = async (change: () => void | Promise<void>) => {
    const reply = invoke();
    const invocation = waiting()[0];
    expect(invocation.take()).not.toBeNull();
    await change();
    expect([invocation.current(), invocation.take(), invocation.takeStart()]).toEqual([false, null, false]);
    invocation.finish(answer(invocation.request.id));
    return reply;
  };
  expect(await asked(() => { seedSessions(session('ses_1', DIRECTORY), session('ses_2', DIRECTORY)); select('ses_2'); })).toBeNull();
  select('ses_1');
  expect(await asked(() => { seedSessions(session('ses_1', `${DIRECTORY}/worktree`)); })).toBeNull();
  seedSessions(session('ses_1', DIRECTORY));
  expect(await asked(() => markNode('unreachable'))).toBeNull();
  await markNode('online');
  expect(await asked(() => listGuests([]))).toBeNull();
  await listGuests([machineGuest()]);

  const live = invoke();
  const invocation = waiting()[0];
  invocation.take();
  invocation.finish(answer(invocation.request.id));
  expect(await live).toMatchObject({ type: 'resolve-result' });
});

test('a command waits for the machine to finish before timing out the extension', async () => {
  jest.useFakeTimers();
  const reply = invoke();
  const invocation = waiting()[0];
  invocation.take();
  const generated = invocation.waitForMachine();
  const started = invocation.waitForMachine();
  generated();
  jest.advanceTimersByTime(GUEST_REQUEST_TIMEOUT_MS * 2);
  expect(invocation.wasDelivered()).toBe(true);
  started();
  jest.advanceTimersByTime(GUEST_REQUEST_TIMEOUT_MS);
  expect(await reply).toBeNull();
  expect(waiting()).toHaveLength(0);
});

test('an invocation ends at its deadline, and consent time does not count against it', async () => {
  jest.useFakeTimers();
  const reply = invoke();
  const invocation = waiting()[0];
  invocation.beginConsent();
  jest.advanceTimersByTime(GUEST_REQUEST_TIMEOUT_MS * 3);
  expect(waiting()).toHaveLength(1);
  expect(invocation.take()).not.toBeNull();
  jest.advanceTimersByTime(GUEST_REQUEST_TIMEOUT_MS - 1);
  expect(waiting()).toHaveLength(1);
  jest.advanceTimersByTime(1);
  expect(await reply).toBeNull();
  expect(waiting()).toHaveLength(0);
  expect(invocation.wasDelivered()).toBe(false);
});
