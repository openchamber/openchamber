import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { GUEST_REQUEST_TIMEOUT_MS, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestMessage, type HostMessage, type HostReadyContext } from '@openchamber/sdk';
import { Window } from 'happy-dom';

const NODE = 'a1b2c3d4e5f6';
const DIRECTORY = `/nodes/${NODE}/repo`;
const INSTALL = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'] as const;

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
let frameClicked = false;
let focused = false;
Object.defineProperty(dom.navigator, 'userActivation', { configurable: true, get: () => ({ isActive: pressed }) });
let frame: HTMLIFrameElement | null = null;
Object.defineProperty(dom.document, 'activeElement', { configurable: true, get: () => (focused ? frame : null) });
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, DOMParser: dom.DOMParser,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  MutationObserver: dom.MutationObserver, getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

let install: string = INSTALL[0];
type Permissions = { desk?: { storageId: string; allowed: boolean } };
let permissions: Permissions = {};
let writes: unknown[] = [];
let starts = 0;
spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const request = input instanceof Request ? input : new Request(new URL(String(input), 'http://machine.test'), init);
  const { pathname } = new URL(request.url);
  if (pathname.endsWith('/guests')) {
    return Response.json({ guests: [{
      id: 'desk', name: 'Desk', icon: 'apps', version: '1.0.0', entry: 'index.html', storageId: install,
      capabilities: { requested: ['sessions'], granted: ['sessions'] },
    }] });
  }
  if (pathname.endsWith('/chat-permissions')) return Response.json(permissions);
  if (pathname.endsWith('/chat-permission')) {
    const decision: { storageId: string; allowed: boolean } = await request.json();
    writes.push(decision);
    permissions = { desk: decision };
    return Response.json({});
  }
  if (pathname.endsWith('/start-session')) {
    starts += 1;
    return Response.json({ sessionId: 'ses_new', sent: 'sent' });
  }
  return new Promise<Response>(() => undefined);
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useI18nStore } = await import('@/lib/i18n/store');
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { useMachineGuestsWatch } = await import('@/lib/guests/machine-store');
const { setGuestScopePaths } = await import('@/lib/guests/folders');
const { invokeMachineGuest, useMachineInvocations } = await import('@/lib/guests/machine-invocation');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { usePendingMachineCompose } = await import('@/components/chat/composer/pendingMachineCompose');
const { getChatDraftIdentityKey, workDraftComposerKey } = await import('@/lib/chatDraftPersistence');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { usePendingComposerReferences } = await import('@/components/chat/composer/pendingComposerReferences');
const { ChatColumnIdentityContext } = await import('@/components/chat/chatColumnSession');
const { useMachineGuestFrame } = await import('./useMachineGuestFrame');

type Invocation = NonNullable<Parameters<typeof useMachineGuestFrame>[0]['invocation']>;

const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;
const session = (id: string) => ({
  id, projectID: 'proj_1', directory: DIRECTORY, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
const seedSessions = (...ids: string[]) => useGlobalSessionsStore.setState({ entityById: new Map(ids.map((id) => [id, session(id)])) });
const select = (sessionId: string) => useSessionUIStore.setState({ currentSessionId: sessionId });
const tokens = {
  background: '#000', elevated: '#000', foreground: '#fff', muted: '#888', subtle: '#444', border: '#222', hover: '#111', selection: '#333',
  focus: '#06f', primary: '#06f', mutedSurface: '#111', elevatedForeground: '#fff', active: '#222', selectionForeground: '#fff',
  primaryForeground: '#fff', primaryText: '#06f', successText: '#0a0', warningText: '#fa0', errorText: '#f00', infoText: '#06f',
  success: '#0a0', warning: '#fa0', error: '#f00', info: '#06f', font: 'sans-serif', mono: 'monospace', radius: '4px',
};
const ready: HostReadyContext = {
  theme: { mode: 'dark', tokens }, locale: 'en', directory: '/repo', session: { id: 'ses_1', title: 'ses_1', busy: false },
  surface: 'panel', connection: { connected: false, account: '' }, settings: {}, item: null,
};

const posted: HostMessage[] = [];
const guestWindow = { postMessage: (message: HostMessage) => { posted.push(message); } };

function Watch() {
  useMachineGuestsWatch(NODE);
  return null;
}
function Frame({ invocation, context, postItem }: { invocation?: Invocation; context: HostReadyContext; postItem: () => void }) {
  const { iframeRef, dialog } = useMachineGuestFrame({
    nodeId: NODE, guestId: 'desk', invocation, page: '<p></p>', isolated: true, ready: context, postItem,
    onKeyboardTaken: () => { throw new Error('Unexpected keyboard takeover'); },
  });
  return (
    <>
      {dialog}
      <iframe ref={(element) => {
        if (element && !Object.hasOwn(element, 'contentWindow')) Object.defineProperty(element, 'contentWindow', { value: guestWindow });
        frame = element;
        iframeRef.current = element;
      }} />
    </>
  );
}
let root: ReturnType<typeof createRoot>;
const draw = (invocation?: Invocation, context = ready, postItem = () => {}, columnId?: string) => act(async () => root.render(
  <I18nProvider><ChatColumnIdentityContext.Provider value={columnId ?? null}>
    <Watch /><Frame invocation={invocation} context={context} postItem={postItem} />
  </ChatColumnIdentityContext.Provider></I18nProvider>,
));
const flush = () => act(async () => { for (let turn = 0; turn < 50; turn += 1) await Promise.resolve(); });
const fromGuest = async (message: GuestMessage) => {
  const event = new dom.Event('message');
  Object.defineProperties(event, { data: { value: { message, clicked: frameClicked } }, source: { value: guestWindow } });
  await act(async () => { dom.dispatchEvent(event); });
  await flush();
};
const startSession = (id: string) => fromGuest({
  ...envelope, type: 'start-session', id, payload: { providerId: 'gitlab', id: '!12', title: 'Fix login', url: 'https://example.com/merge/12', kind: 'pull' },
});
const answerOf = (id: string) => posted.find((message) => message.type === 'result' && message.id === id);
const delivered = () => posted.filter((message) => message.type === 'resolve');
const hello = () => fromGuest({ ...envelope, type: 'hello' });
const promptOpen = () => [...document.querySelectorAll('button')].some((candidate) => candidate.textContent === 'Always allow');
const clickPrompt = async (label: string) => {
  const button = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
  await act(async () => { button?.click(); });
  await flush();
  return button !== undefined;
};
const invoke = () => {
  const reply = invokeMachineGuest(NODE, 'desk', { type: 'resolve', payload: { command: 'task', args: '' } });
  const [invocation] = useMachineInvocations.getState().requests.slice(-1);
  return { reply, invocation };
};
const listGuests = async () => {
  await act(async () => EventSourceFixture.last?.onmessage?.({ data: JSON.stringify({ type: 'openchamber:node-guests-changed', properties: { nodeId: NODE } }) }));
  await flush();
};

let clock = 0;
let spy: { mockRestore(): void };
beforeEach(async () => {
  clock = 1_000;
  pressed = false;
  frameClicked = false;
  focused = false;
  install = INSTALL[0];
  permissions = { desk: { storageId: INSTALL[0], allowed: true } };
  writes = [];
  starts = 0;
  posted.length = 0;
  spy = spyOn(performance, 'now').mockImplementation(() => clock);
  await act(async () => applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online', projects: [] }])));
  setGuestScopePaths([DIRECTORY]);
  seedSessions('ses_1');
  select('ses_1');
  usePendingMachineCompose.setState({ pending: new Map() });
  usePendingComposerReferences.setState({ pending: [] });
  useMachineInvocations.setState({ requests: [] });
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await draw();
  await listGuests();
});
afterEach(async () => {
  spy.mockRestore();
  await act(async () => useI18nStore.setState({ locale: 'en' }));
  await act(async () => root.unmount());
});
afterAll(() => dom.happyDOM.close());

test('a frame writes nothing without a click in it, and starts at most one session per click', async () => {
  pressed = true;
  focused = true;
  await startSession('s-1');
  expect([starts, answerOf('s-1')]).toMatchObject([0, { ok: false }]);
  await fromGuest({ ...envelope, type: 'compose', id: 'c-1', payload: { text: 'hello' } });
  expect([usePendingMachineCompose.getState().pending.size, answerOf('c-1')]).toMatchObject([0, { ok: false }]);
  await fromGuest({ ...envelope, type: 'attach', id: 'a-1', payload: {
    providerId: 'desk', id: 'T1', title: 'Ticket', url: 'https://example.org/T1',
  } });
  expect([usePendingComposerReferences.getState().pending, answerOf('a-1')]).toMatchObject([[], { ok: false }]);

  frameClicked = true;
  focused = false;
  await startSession('s-2');
  expect([starts, answerOf('s-2')]).toMatchObject([0, { ok: false }]);

  focused = true;
  await startSession('s-3');
  expect([starts, answerOf('s-3')]).toMatchObject([1, { ok: true }]);
  await startSession('s-4');
  expect([starts, answerOf('s-4')]).toMatchObject([1, { ok: false }]);
  clock += 5_001;
  await startSession('s-5');
  expect(starts).toBe(2);
});

test('a command or action starts one session per press, and only after it was handed over', async () => {
  pressed = true;
  const { invocation } = invoke();
  await draw(invocation);
  await startSession('s-1');
  expect([starts, answerOf('s-1')]).toMatchObject([0, { ok: false }]);

  await hello();
  expect(delivered()).toHaveLength(1);
  await startSession('s-2');
  expect([starts, answerOf('s-2')]).toMatchObject([1, { ok: true }]);
  await startSession('s-3');
  expect([starts, answerOf('s-3')]).toMatchObject([1, { ok: false }]);

  pressed = false;
  const unpressed = invoke();
  await draw(unpressed.invocation);
  await hello();
  expect(delivered()).toHaveLength(2);
  await startSession('s-4');
  expect([starts, answerOf('s-4')]).toMatchObject([1, { ok: false }]);
});

test('a machine command belongs to the draft that asked for it, even in the same folder', async () => {
  const draft = { ...useSessionUIStore.getState().newSessionDraft, open: true, directoryOverride: DIRECTORY, workDraftId: 'first' };
  useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: draft });
  const { invocation, reply } = invoke();
  await draw(invocation, { ...ready, session: null });
  await hello();
  expect(delivered()).toHaveLength(1);
  await fromGuest({ ...envelope, type: 'compose', id: 'first', payload: { text: 'Check order' } });
  const key = getChatDraftIdentityKey({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId: workDraftComposerKey('first') });
  expect(usePendingMachineCompose.getState().consume(key)).toEqual({ text: 'Check order', mode: 'append' });
  useSessionUIStore.setState({ newSessionDraft: { ...draft, workDraftId: 'second' } });
  await fromGuest({ ...envelope, type: 'compose', id: 'second', payload: { text: 'Another order' } });
  expect(answerOf('second')).toMatchObject({ ok: false });
  invocation.finish({ ...envelope, type: 'resolve-result', id: invocation.request.id, payload: { item: null } });
  expect(await reply).toBeNull();
});

test('a block attach in a pinned column targets that column composer, never the main one on the same session', async () => {
  frameClicked = true;
  focused = true;
  await draw(undefined, ready, () => {}, 'pinned-column');
  await fromGuest({ ...envelope, type: 'attach', id: 'a-pinned', payload: {
    providerId: 'desk', id: 'T1', title: 'Ticket', url: 'https://example.org/T1',
  } });
  expect(answerOf('a-pinned')).toMatchObject({ ok: true });
  expect(usePendingComposerReferences.getState().pending).toMatchObject([
    { target: { kind: 'session', sessionId: 'ses_1', columnId: 'pinned-column' } },
  ]);
});

test('a block attach carries the machine panel id used since #8589', async () => {
  frameClicked = true;
  focused = true;
  await fromGuest({ ...envelope, type: 'attach', id: 'a-ok', payload: {
    providerId: 'desk', id: 'T1', title: 'Ticket', url: 'https://example.org/T1',
  } });
  expect(answerOf('a-ok')).toMatchObject({ ok: true });
  expect(usePendingComposerReferences.getState().consume({ kind: 'session', sessionId: 'ses_1' })).toMatchObject([
    { kind: 'guest', providerId: `node:${NODE}:desk`, id: 'T1' },
  ]);
});

test('a reinstall keeps the saved consent for the same machine and extension', async () => {
  install = INSTALL[0];
  await listGuests();
  const { reply, invocation } = invoke();
  await draw(invocation);
  await hello();
  expect([promptOpen(), writes]).toEqual([false, []]);
  expect(delivered()).toMatchObject([{ type: 'resolve' }]);
  invocation.finish(null);
  await reply;
});

test('a full removal forgets the answer, so the next install asks again', async () => {
  install = INSTALL[1];
  await listGuests();
  const { reply, invocation } = invoke();
  await draw(invocation);
  await hello();
  expect([delivered(), writes]).toEqual([[], []]);

  expect(await clickPrompt('Always allow')).toBe(true);
  expect([delivered(), writes]).toMatchObject([[{ type: 'resolve' }], [{ storageId: INSTALL[1], allowed: true }]]);
  invocation.finish(null);
  await reply;

  const again = invoke();
  await draw(again.invocation);
  await hello();
  expect([delivered(), writes]).toMatchObject([[{}, {}], [{}]]);
  again.invocation.finish(null);
  await again.reply;

  install = INSTALL[0];
  await listGuests();
  const denied = invoke();
  await draw(denied.invocation);
  await hello();
  expect(await clickPrompt('Deny')).toBe(true);
  expect(delivered()).toHaveLength(2);
  expect(writes[1]).toEqual({ storageId: INSTALL[0], allowed: false });
  expect(await denied.reply).toBeNull();
});

test('a chat that changed while the prompt was open gets no answer saved and nothing delivered', async () => {
  permissions = {};
  const { reply, invocation } = invoke();
  await draw(invocation);
  await hello();
  expect(promptOpen()).toBe(true);
  seedSessions('ses_1', 'ses_2');
  select('ses_2');
  expect(await clickPrompt('Always allow')).toBe(true);
  expect([delivered(), writes]).toEqual([[], []]);
  expect(await reply).toBeNull();
});

test('a start that waited past its deadline for an answer is refused', async () => {
  permissions = {};
  frameClicked = true;
  focused = true;
  await startSession('s-1');
  clock += GUEST_REQUEST_TIMEOUT_MS + 1;
  await clickPrompt('Always allow');
  expect([starts, answerOf('s-1')]).toMatchObject([0, { ok: false }]);
});

test('a busy or title change updates the session without repeating the item', async () => {
  const item = { kind: 'link', identifier: 'DEMO-9' } as const;
  let consumed = 0;
  const withItem = { ...ready, item };
  await draw(undefined, withItem, () => { consumed += 1; });
  await hello();
  const readyItems = () => posted.filter((message) => message.type === 'ready' && message.payload.item !== null).length;
  expect([readyItems(), consumed]).toEqual([1, 1]);

  await draw(undefined, { ...withItem, session: { id: 'ses_1', title: 'Renamed', busy: true } }, () => { consumed += 1; });
  expect([readyItems(), consumed]).toEqual([1, 1]);
  expect(posted.at(-1)).toMatchObject({ type: 'session', payload: { session: { title: 'Renamed', busy: true } } });

  const second = { ...item };
  const again = { ...withItem, item: second };
  await draw(undefined, { ...again, session: { id: 'ses_1', title: 'Renamed', busy: true } }, () => { consumed += 1; });
  expect([readyItems(), consumed]).toEqual([2, 2]);
  await draw(undefined, { ...again, session: { id: 'ses_1', title: 'Renamed', busy: false } }, () => { consumed += 1; });
  await draw(undefined, { ...again, session: { id: 'ses_1', title: 'Renamed', busy: true } }, () => { consumed += 1; });
  expect([readyItems(), consumed]).toEqual([2, 2]);

  await draw(undefined, { ...again, locale: 'es' }, () => { consumed += 1; });
  expect(readyItems()).toBe(3);

  const action = { kind: 'session', action: 'review', sessionId: 'ses_1', sessionTitle: 'Renamed', directory: DIRECTORY } as const;
  await draw(undefined, { ...ready, item: action }, () => { throw new Error('Panel action delivered twice'); });
  expect(readyItems()).toBe(4);
});

test('a locale change keeps the page\'s live subscriptions', async () => {
  await fromGuest({ ...envelope, type: 'workspace-subscribe', id: 'w-1', payload: { subscriptionId: 'sub-1', query: { kind: 'projects' } } });
  const snapshots = () => posted.filter((message) => message.type === 'workspace').length;
  const before = snapshots();
  expect(before).toBeGreaterThan(0);

  await act(async () => useI18nStore.setState({ locale: 'es' }));
  await act(async () => applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'unreachable', projects: [] }])));
  await flush();
  expect(snapshots()).toBeGreaterThan(before);
});
