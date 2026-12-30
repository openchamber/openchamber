import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { FormRequest, Message, Part, Session } from '@/lib/opencode/model';

// React detects input-event support when its DOM renderer is first imported, so the window comes first.
const dom = new Window({ url: 'http://localhost' });
const globals = {
  window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLTextAreaElement: dom.HTMLTextAreaElement, Node: dom.Node,
  Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver, getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
};
for (const [name, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async () => Response.json({}), originalFetch);

const { createRoot } = await import('react-dom/client');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../../web/src/api/index');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { SyncProvider } = await import('@/sync/sync-context');
const { OpenCode } = await import('@opencode/client');
const { opencodeClient, OpencodeApiError } = await import('@/lib/opencode/client');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } = await import('@/sync/global-blocking-requests');
const { useConnectionRecoveryStore } = await import('@/components/connection/connectionRecovery');
const { useNodesStore, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { resetFormDrafts } = await import('@/components/chat/formDrafts');
const { getRuntimeKey, getRuntimeApiBaseUrl, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { captureSelectionMarkdownForChat } = await import('@/lib/addSelectionToChat');
const { loadMarkdownRendererModule } = await import('@/components/chat/markdownRendererLoader');
const { OverviewPage } = await import('./OverviewView');
await loadMarkdownRendererModule();

afterAll(() => { globalThis.fetch = originalFetch; });

const sdk = OpenCode.make({
  baseUrl: 'https://sync.test',
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const body = path.endsWith('/location') ? { directory: '/workspace', project: { id: 'project', directory: '/workspace', canonical: '/workspace' } }
      : path.endsWith('/session/active') ? {} : { data: [] };
    return Response.json(body);
  },
});

const NOW = Date.now();
const session = (id: string, title: string, extra: Partial<Session> = {}): Session => ({
  id, directory: '/repo', projectID: 'project', title, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: NOW - 1000, updated: NOW - 1000 }, ...extra,
});

type Item = { info: Message; parts: Part[] };
const base = (id: string) => ({ id, sessionID: 'a' });
const user = (id: string, text: string): Item => ({
  info: { ...base(id), role: 'user', time: { created: 1 } },
  parts: [{ ...base(`${id}:t`), messageID: id, type: 'text', text }],
});
/** A content item of an agent's message: a string is text, `call:x` a tool call, `think:x` reasoning. */
const agent = (id: string, ...content: string[]): Item => ({
  info: { ...base(id), role: 'assistant', time: { created: 1, completed: 2 }, agent: 'build', providerID: 'p', modelID: 'm' },
  parts: content.map((value, index): Part => {
    const part = { ...base(`${id}:${index}`), messageID: id };
    if (value.startsWith('call:')) {
      return { ...part, type: 'tool', callID: value.slice(5), tool: 'question', state: { status: 'completed', input: {}, output: 'SECRET OUTPUT', metadata: { title: 'SECRET TITLE' }, time: { start: 1, end: 2 } } };
    }
    if (value.startsWith('think:')) return { ...part, type: 'reasoning', text: value.slice(6), time: { start: 1, end: 2 } };
    return { ...part, type: 'text', text: value };
  }),
});
const idle = (id: string): Item => ({ info: { ...base(id), role: 'idle', time: { created: 1 }, outcome: 'succeeded' }, parts: [] });

/** The transcripts the fake server pages, keyed by session. */
let transcripts = new Map<string, Item[]>();
let reads: string[][] = [];
let signals: AbortSignal[] = [];
let hold: Promise<void> | null = null;
let failWith: Error | null = null;
const cursorOf = (value: string): { id: string; order: 'asc' | 'desc'; direction: string } => JSON.parse(atob(value.replace(/-/g, '+').replace(/_/g, '/')));
const pageOf = (sessionID: string, cursor: string | undefined, limit: number) => {
  const all = transcripts.get(sessionID) ?? [];
  const from = cursor ? cursorOf(cursor) : undefined;
  const at = all.findIndex((item) => item.info.id === from?.id);
  const rest = !from ? all : at === -1 ? [] : from.order === 'asc' ? all.slice(at + 1) : all.slice(0, at).reverse();
  const items = rest.slice(0, limit);
  // As the client does: a short page is the last one.
  return { items, cursor: items.length < limit ? {} : { next: 'more' } };
};

spyOn(opencodeClient, 'getSessionMessage').mockImplementation(async (sessionID, messageID, directory, signal) => {
  reads.push(['get', sessionID, messageID, String(directory)]);
  if (signal) signals.push(signal);
  const failure = failWith;
  await hold;
  if (failure) throw failure;
  const found = transcripts.get(sessionID)?.find((item) => item.info.id === messageID);
  if (!found) throw new OpencodeApiError('session.message.get', 'gone', { status: 404 });
  return found;
});
spyOn(opencodeClient, 'getSessionMessages').mockImplementation(async (sessionID, options, directory) => {
  const from = options?.cursor ? cursorOf(options.cursor) : undefined;
  reads.push(['list', sessionID, from ? `${from.order} ${from.direction} ${from.id}` : `${options?.order} from the start`, String(directory), String(options!.limit)]);
  if (options?.signal) signals.push(options.signal);
  const failure = failWith;
  await hold;
  if (failure) throw failure;
  return pageOf(sessionID, options?.cursor, options!.limit!);
});
spyOn(opencodeClient, 'getSessionInbox').mockImplementation(async (sessionID) => {
  reads.push(['inbox', sessionID]);
  return [];
});

type Metadata = NonNullable<FormRequest['metadata']>;
const form = (sessionID: string, id: string, tool: Metadata[string] | null = { messageID: 'card', id: 'call_1' }): FormRequest => ({
  id, sessionID, title: 'Questions', metadata: tool === null ? { kind: 'question' } : { kind: 'question', tool },
  fields: [{ key: 'q1', type: 'string', description: 'Which branch should this go to?' }],
});
const ask = (value: FormRequest, directory = '/repo') => act(async () => {
  applyGlobalBlockingRequestEvents(directory, [{ type: 'form.created', properties: { form: value } }]);
});
const settle = (sessionID: string, formID: string) => act(async () => {
  applyGlobalBlockingRequestEvents('/repo', [{ type: 'form.settled', properties: { sessionID, formID } }]);
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  reads = [];
  signals = [];
  hold = null;
  failWith = null;
  transcripts = new Map([['a', [user('u1', 'Please ship it'), agent('card', 'Before the card', 'call:call_1', 'After the card')]]]);
  useConfigStore.setState({ isConnected: true });
  useGlobalSessionsStore.getState().applySnapshot([
    session('a', 'Alpha'), session('b', 'Beta'), session('c', 'Gamma'),
    session('a-child', 'Alpha helper', { parentID: 'a', directory: '/elsewhere' }),
  ], [], 'ready');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  resetGlobalBlockingRequests();
  resetFormDrafts();
  useConnectionRecoveryStore.setState({ actionsUnavailable: false });
  useNodesStore.getState().resetForRuntimeSwitch();
});

const mount = (layout: 'page' | 'mobile' = 'page') => act(async () => root.render(
  <SyncProvider sdk={sdk} directory="/repo">
    <RuntimeAPIContext.Provider value={createWebAPIs()}>
      <I18nProvider>
        <TooltipProvider><OverviewPage layout={layout} onLeave={() => {}} /></TooltipProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>
  </SyncProvider>,
));

const area = () => container.querySelector<HTMLElement>('[role="region"]');
const row = (title: string) => [...container.querySelectorAll<HTMLElement>('.group')].find((item) => item.textContent?.includes(title))!;
const buttonNamed = (name: string, within: Element = area()!) => [...within.querySelectorAll('button')].find((item) => item.textContent === name);
const click = (target: HTMLElement) => act(async () => { target.click(); });
const press = async (name: string) => { await click(buttonNamed(name)!); await tick(); };
/** Lets the faked reads settle: every one is a promise, and the renderer is loaded before the first case. */
const tick = async () => {
  for (let turn = 0; turn < 3; turn += 1) await act(async () => {});
};
const open = async (title = 'Alpha') => {
  await click(buttonNamed('Answer', row(title))!);
  await tick();
};
const show = async (title = 'Alpha') => {
  await open(title);
  await press('Show text');
};
/** What the text section shows, in order. */
const drawn = () => [...area()!.querySelectorAll('[data-question-text], [data-question-mark]')]
  .map((node) => (node.hasAttribute('data-question-mark') ? '|' : `${node.getAttribute('data-question-text')}: ${node.textContent?.trim()}`));
const section = () => area()!.querySelector<HTMLElement>('[data-selection-kept-from-chat]');
const many = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => agent(`${prefix}${index}`, `${prefix} ${index}`));

test('opening Overview and "Answer" with many waiting forms reads no transcript and no inbox', async () => {
  await ask(form('a', 'f1'));
  await ask(form('b', 'f2'));
  await ask(form('c', 'f3'));
  await ask(form('a-child', 'f4'), '/elsewhere');
  await mount();
  await tick();
  for (const title of ['Alpha', 'Beta', 'Gamma']) {
    await open(title);
    expect(buttonNamed('Show text')).toBeDefined();
  }
  expect(reads).toEqual([]);
});

test('one tap makes two reads, the second from the card on, and "Earlier" and "Later" one more each', async () => {
  const before = [user('u1', 'Start'), ...many('b', 60)];
  const after = many('n', 60);
  transcripts.set('a', [...before, agent('card', 'call:call_1'), ...after]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  expect(reads).toEqual([
    ['list', 'a', 'desc next card', '/repo', '20'],
    ['list', 'a', 'asc next b59', '/repo', '21'],
  ]);
  expect(drawn()).toEqual([...Array.from({ length: 20 }, (_, i) => `agent: b ${40 + i}`), '|', ...Array.from({ length: 20 }, (_, i) => `agent: n ${i}`)]);
  reads = [];
  await press('Earlier');
  expect(reads).toEqual([['list', 'a', 'desc next b40', '/repo', '20']]);
  expect(drawn()[0]).toBe('agent: b 20');
  reads = [];
  await press('Later');
  expect(reads).toEqual([['list', 'a', 'asc next n19', '/repo', '20']]);
  expect(drawn().at(-1)).toBe('agent: n 39');
  expect(drawn()).toHaveLength(81);
});

const cases: [string, Item[], string[], string[]?][] = [
  ['after the card', [user('u', 'Go'), agent('card', 'call:call_1'), agent('z', 'Later text'), idle('i')], ['user: Go', '|', 'agent: Later text']],
  ['before the card', [user('u', 'Go'), agent('x', 'Early text'), agent('card', 'call:call_1')], ['user: Go', 'agent: Early text', '|']],
  ['on both sides, in one message', [agent('card', 'Before', 'call:call_1', 'After')], ['agent: Before', '|', 'agent: After']],
  ['only in other turns', [
    user('u0', 'Old'), agent('x', 'Old answer'), idle('i0'),
    user('u', ''), agent('card', 'call:call_1'), idle('i1'),
    user('u2', 'Next'), agent('z', 'Next answer'),
  ], ['|'], ['No text in this turn.']],
  ['nowhere', [agent('card', 'call:call_1')], ['|'], ['No text in this turn.']],
  ['two cards in one message, the second asking', [agent('card', 'One', 'call:other', 'Two', 'call:call_1', 'Three')], ['agent: One', 'agent: Two', '|', 'agent: Three']],
  ['with tool calls and reasoning', [agent('x', 'think:SECRET THOUGHT', 'call:x'), agent('card', 'Said', 'think:SECRET', 'call:call_1')], ['agent: Said', '|']],
  ['a turn that began without a user message', [agent('x', 'Old'), idle('i'), agent('card', 'New', 'call:call_1')], ['agent: New', '|']],
  ['a call that is not among the parts', [agent('card', 'Said')], ['agent: Said', '|']],
  ['that goes on after the user wrote while the agent worked', [
    user('u', 'Go'), agent('x', 'First'), user('s0', 'Also this'), agent('card', 'call:call_1'), user('s', 'And the tests'), agent('z', 'The long explanation'), idle('i'),
    user('u2', 'Next'),
  ], ['user: Go', 'agent: First', 'user: Also this', '|', 'user: And the tests', 'agent: The long explanation']],
];
for (const [name, transcript, expected, notes] of cases) test(`shows the card's turn: text ${name}`, async () => {
  transcripts.set('a', transcript);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  expect(drawn()).toEqual(expected);
  for (const note of notes ?? []) expect(area()!.textContent).toContain(note);
  expect(area()!.textContent).not.toContain('SECRET');
  expect(buttonNamed('Later')).toBeDefined();
});

test('"Earlier" shows the turn before and marks where it begins; a card in the first message has no "Earlier"', async () => {
  transcripts.set('a', [agent('card', 'call:call_1')]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  expect(buttonNamed('Earlier')).toBeUndefined();
  await press('Hide text');

  transcripts.set('a', [user('u0', 'Old'), agent('x', 'Old answer'), idle('i0'), user('u', 'Now'), agent('card', 'call:call_1'), idle('i'), user('u2', 'Next')]);
  await press('Show text');
  expect(drawn()).toEqual(['user: Now', '|']);
  reads = [];
  await press('Earlier');
  // The page before already reached the start of the chat: nothing is left to read.
  expect(reads).toEqual([]);
  expect(drawn()).toEqual(['user: Old', 'agent: Old answer', 'user: Now', '|']);
  expect(area()!.textContent).toContain('Another turn');
  await press('Later');
  expect(drawn().at(-1)).toBe('user: Next');
  expect(area()!.textContent?.match(/Another turn/g)).toHaveLength(2);
});

test('"Later" with nothing new says so, and reads a message that was still being written again', async () => {
  const writing = agent('z', 'Half');
  writing.info = { ...writing.info, role: 'assistant', time: { created: 1 }, agent: 'build', providerID: 'p', modelID: 'm' };
  transcripts.set('a', [agent('card', 'call:call_1'), writing]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  reads = [];
  await press('Later');
  expect(reads).toEqual([['list', 'a', 'asc next card', '/repo', '20']]);
  expect(area()!.textContent).toContain('Nothing later yet.');
  transcripts.set('a', [agent('card', 'call:call_1'), agent('z', 'Half and whole')]);
  await press('Later');
  expect(drawn()).toEqual(['|', 'agent: Half and whole']);
  expect(area()!.textContent).not.toContain('Nothing later yet.');
});

const stillWriting = (item: Item): Item => ({ ...item, info: { ...item.info, role: 'assistant', time: { created: 1 }, agent: 'build', providerID: 'p', modelID: 'm' } });

test('"Later" reads an unfinished question message again, also after the user wrote below it', async () => {
  const start = [user('u', 'Go'), agent('x', 'Done before')];
  transcripts.set('a', [...start, stillWriting(agent('card', 'call:call_1')), user('s', 'And the tests')]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  transcripts.set('a', [...start, stillWriting(agent('card', 'call:call_1', 'Written since')), user('s', 'And the tests')]);
  reads = [];
  await press('Later');
  expect(reads).toEqual([['list', 'a', 'asc next s', '/repo', '20'], ['get', 'a', 'card', '/repo']]);
  expect(drawn()).toEqual(['user: Go', 'agent: Done before', '|', 'agent: Written since', 'user: And the tests']);
  expect(area()!.textContent).not.toContain('Nothing later yet.');
});

test('"Later" reads an unfinished question message beside its page, and leaves it once that is finished', async () => {
  transcripts.set('a', [stillWriting(agent('card', 'call:call_1'))]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  transcripts.set('a', [stillWriting(agent('card', 'call:call_1', 'Written since'))]);
  reads = [];
  await press('Later');
  expect(reads).toEqual([['list', 'a', 'asc next card', '/repo', '20'], ['get', 'a', 'card', '/repo']]);
  expect(drawn()).toEqual(['|', 'agent: Written since']);
  transcripts.set('a', [agent('card', 'call:call_1', 'Written since, and done'), agent('z', 'A later reply')]);
  await press('Later');
  expect(drawn()).toEqual(['|', 'agent: Written since, and done', 'agent: A later reply']);
  reads = [];
  await press('Later');
  expect(reads).toEqual([['list', 'a', 'asc next z', '/repo', '20']]);
});

test('a page full of the user\'s messages after an unfinished question message does not hold "Later" in place', async () => {
  const written = Array.from({ length: 45 }, (_, index) => user(`s${index}`, `also ${index}`));
  transcripts.set('a', [stillWriting(agent('card', 'call:call_1')), ...written]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  expect(drawn().at(-1)).toBe('user: also 19');
  await press('Later');
  expect(drawn().at(-1)).toBe('user: also 39');
  await press('Later');
  expect(drawn().at(-1)).toBe('user: also 44');
});

const held = () => {
  let release = () => {};
  hold = new Promise((resolve) => { release = resolve; });
  return async () => { hold = null; release(); await tick(); };
};

test('"Hide text" aborts the reads and throws their answer away', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await open();
  const release = held();
  await press('Show text');
  expect(area()!.textContent).toContain('Loading...');
  await press('Hide text');
  expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  await release();
  expect(drawn()).toEqual([]);
});

test('closing the area aborts the reads; opened again it reads nothing by itself', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await open();
  const release = held();
  await press('Show text');
  await click(buttonNamed('Answer', row('Alpha'))!);
  expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  reads = [];
  await release();
  await open();
  expect([drawn(), reads]).toEqual([[], []]);
});

test('a question answered elsewhere keeps the text that was read', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await show();
  await settle('a', 'f1');
  expect(area()!.textContent).toContain('Already answered');
  expect(drawn()).toEqual(['user: Please ship it', 'agent: Before the card', '|', 'agent: After the card']);
});

test('a question answered elsewhere during the first read still shows its text', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await open();
  const release = held();
  await press('Show text');
  await settle('a', 'f1');
  expect(signals.map((signal) => signal.aborted)).toEqual([false]);
  await release();
  expect(area()!.textContent).toContain('Already answered');
  expect(drawn()).toHaveLength(4);
});

test('the same form id naming another call is another question; posted again for the same call it stays with its draft', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await show();
  const box = () => area()!.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(box(), 'half');
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
  await ask(form('a', 'f1'));
  expect(area()!.textContent).not.toContain('Already answered');
  expect([box().value, box().disabled, drawn().length]).toEqual(['half', false, 4]);
  for (const tool of [{ messageID: 'card', id: 'call_2' }, { messageID: 'other', id: 'call_1' }, null]) {
    await ask(form('a', 'f1', tool));
    expect(area()!.textContent).toContain('Already answered');
    expect(buttonNamed('Submit')!.disabled).toBe(true);
    await ask(form('a', 'f1'));
    expect(area()!.textContent).not.toContain('Already answered');
  }
});

test('a question that moves to another folder drops the read on its way; once answered the text stays', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await open();
  const release = held();
  await press('Show text');
  await ask(form('a', 'f1'), '/moved');
  expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  await release();
  expect(drawn()).toEqual([]);
  reads = [];
  await press('Show text');
  expect(reads.map((read) => read[3])).toEqual(['/moved', '/moved']);
  await settle('a', 'f1');
  expect(drawn()).toHaveLength(4);
});

test('a staged revert hides what comes from it on, and the whole text when the question\'s message is hidden', async () => {
  transcripts.set('a', [user('a1', 'Go'), agent('card', 'Before', 'call:call_1'), agent('d1', 'Reverted away'), agent('d2', 'Also reverted')]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  const revert = (messageID: string | undefined) => act(async () => useGlobalSessionsStore.getState()
    .upsertSession(session('a', 'Alpha', messageID ? { revert: { messageID } } : {})));
  // Set, moved or taken back, the marker drops what was read; the next tap reads under it.
  for (const [marker, shown] of [['d1', 3], ['card', 0], ['a1', 0], ['b0', 0], ['z9', 5], [undefined, 5]] as const) {
    await revert(marker);
    expect([drawn(), buttonNamed('Show text') !== undefined]).toEqual([[], true]);
    await press('Show text');
    expect(drawn()).toHaveLength(shown);
    expect(section()!.textContent!.includes('This message is no longer in the chat.')).toBe(shown === 0);
  }
});

test('a committed revert does not bring the cut-off text back', async () => {
  const kept = [user('a1', 'Go'), agent('card', 'Before', 'call:call_1')];
  transcripts.set('a', [...kept, agent('d1', 'Reverted away')]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  const marked = (revert: Session['revert']) => act(async () => useGlobalSessionsStore.getState().upsertSession(session('a', 'Alpha', { revert })));
  await marked({ messageID: 'd1' });
  await press('Show text');
  // OpenCode deletes the messages and takes the marker away.
  transcripts.set('a', kept);
  await marked(undefined);
  expect(area()!.textContent).not.toContain('Reverted away');
  await press('Show text');
  expect(drawn()).toEqual(['user: Go', 'agent: Before', '|']);
});

test('an answer for one session never shows under another session\'s form with the same id', async () => {
  transcripts.set('b', [agent('card', 'Beta text', 'call:call_1')]);
  await ask(form('a', 'f1'));
  await ask(form('b', 'f1'));
  await mount();
  await open('Alpha');
  const release = held();
  await press('Show text');
  await open('Beta');
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  await release();
  expect(drawn()).toEqual([]);
  await press('Show text');
  expect(drawn()).toEqual(['agent: Beta text', '|']);
});

test('an answer that arrives after the server was switched away and back is thrown away', async () => {
  const origin = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  await ask(form('a', 'f1'));
  await mount();
  await open();
  const release = held();
  await press('Show text');
  await act(async () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'other' });
    switchRuntimeEndpoint(origin);
  });
  await release();
  expect(drawn()).toEqual([]);
  expect(area()?.textContent ?? '').not.toContain('After the card');
});

test('another server drops the text that was read and aborts the reads still on the way', async () => {
  const origin = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  const other = () => act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'other' }));
  await ask(form('a', 'f1'));
  await mount();
  await show();
  await other();
  expect(area()!.textContent).not.toContain('After the card');
  await act(async () => switchRuntimeEndpoint(origin));

  const release = held();
  signals = [];
  await press('Show text');
  await other();
  expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  await release();
  expect(drawn()).toEqual([]);
  await act(async () => switchRuntimeEndpoint(origin));
});

test('a subagent\'s question reads the subagent\'s session in its own folder', async () => {
  transcripts.set('a-child', [agent('card', 'From the helper', 'call:call_1')]);
  await ask(form('a-child', 'f1'), '/elsewhere');
  await mount();
  await show();
  expect(reads.map((read) => [read[1], read[3]])).toEqual([['a-child', '/elsewhere'], ['a-child', '/elsewhere']]);
  expect(drawn()).toEqual(['agent: From the helper', '|']);
});

const LINKS = 'See [the notes](docs/notes.md) and ![the picture](pic.png).';

test('with no known folder the reads go where the question was asked, and links and images are plain text', async () => {
  await act(async () => useGlobalSessionsStore.getState().applySnapshot([session('nowhere', 'Alpha', { directory: '' })], [], 'ready'));
  transcripts.set('nowhere', [agent('card', LINKS, 'call:call_1')]);
  await ask(form('nowhere', 'f1'), '/asked-here');
  await mount();
  await show();
  expect(reads.map((read) => read[3])).toEqual(['/asked-here', '/asked-here']);
  expect(drawn()[0]).toBe(`agent: ${LINKS}`);
  expect(section()!.querySelectorAll('a, img')).toHaveLength(0);
});

test('with a known folder the text is Markdown', async () => {
  transcripts.set('a', [agent('card', '**Bold** and [a site](https://example.com/x)\n\n| h |\n| - |\n| cell |', 'call:call_1')]);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  expect(section()!.querySelector('[data-streamdown="strong"], strong')?.textContent).toBe('Bold');
  expect(section()!.querySelector('td')?.textContent).toBe('cell');
  expect(section()!.querySelector('a[href="https://example.com/x"]')).not.toBeNull();
});

test('a session on a linked machine is read there, and not at all while the machine is unreachable', async () => {
  const machine = 'a1b2c3d4e5f6';
  const directory = `/nodes/${machine}/home/me/repo`;
  await act(async () => useGlobalSessionsStore.getState().applySnapshot([session('a', 'Alpha', { directory })], [], 'ready'));
  await ask(form('a', 'f1'), directory);
  await mount();
  const marks = (reach: 'online' | 'unreachable') => act(async () => useNodesStore.getState().applyMarks(parseNodeMarks([{
    id: machine, name: 'Laptop', state: 'complete', conflicts: 0, reach, route: 'ssh', slots: null, projects: [],
  }]) ?? []));
  await marks('unreachable');
  await show();
  expect(reads).toEqual([]);
  expect(section()!.textContent).toContain('Laptop');
  await marks('online');
  await press('Try again');
  expect(reads.map((read) => read[3])).toEqual([directory, directory]);
  expect(drawn()).toContain('agent: After the card');
});

test('with the connection lost nothing is read, and the text stays once read', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await open();
  await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: true }));
  await press('Show text');
  expect(reads).toEqual([]);
  expect(section()!.textContent).toContain('Connection lost');
  await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: false }));
  await press('Try again');
  await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: true }));
  reads = [];
  await press('Later');
  expect(reads).toEqual([]);
  expect(drawn()).toHaveLength(4);
});

test('a message that is gone says so', async () => {
  transcripts.set('a', []);
  await ask(form('a', 'f1'));
  await mount();
  await show();
  expect(section()!.textContent).toContain('This message is no longer in the chat.');
  expect(section()!.textContent).not.toContain('No text in this turn.');
  expect(buttonNamed('Try again')).toBeUndefined();

  // Gone from a longer chat: there is nothing before it to anchor on, and the first page does not hold it.
  await press('Hide text');
  transcripts.set('a', many('b', 30));
  reads = [];
  await press('Show text');
  expect(reads.map((read) => read[2])).toEqual(['desc next card', 'asc from the start']);
  expect(section()!.textContent).toContain('This message is no longer in the chat.');
});

test('a failed read says so, is not an empty one, can be tried again and never blocks answering', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await open();
  failWith = new Error('boom');
  await press('Show text');
  expect(section()!.textContent).toContain('Could not read the text.');
  expect(section()!.textContent).not.toContain('No text in this turn.');
  expect(area()!.querySelector('textarea')!.disabled).toBe(false);
  failWith = null;
  await press('Try again');
  expect(drawn()).toHaveLength(4);

  failWith = new Error('boom');
  await press('Later');
  expect(section()!.textContent).toContain('Could not read the text.');
  expect(drawn()).toHaveLength(4);
  failWith = null;
  reads = [];
  await press('Try again');
  expect(reads).toHaveLength(1);
  expect(section()!.textContent).not.toContain('Could not read the text.');
});

test('a form that names no message looks as before, and a bad name keeps the form answerable', async () => {
  for (const [id, tool] of [['f1', null], ['f2', { messageID: 7, id: '' }], ['f3', 'card']] as const) {
    await ask(form('a', id, tool));
    await mount();
    await open();
    expect(section()).toBeNull();
    expect(buttonNamed('Show text')).toBeUndefined();
    expect(area()!.firstElementChild!.querySelector('textarea')).not.toBeNull();
    expect(buttonNamed('Submit')).toBeDefined();
    await settle('a', id);
    await click(buttonNamed('Close')!);
  }
});

// happy-dom lays nothing out, so the positions are made up: the text pushes the questions 500 down and its mark sits
// 350 below the top of the page's scroll area.
for (const [name, typing, scrolled, acts] of [
  ['as far as the mark allows', false, 350, ''], ['all the way while the user types in them', true, 500, 'keydown'],
  ['not at all after a wheel during the read', false, 0, 'wheel'], ['not at all after a touch during the read', false, 0, 'touchstart'],
  ['not at all after a key during the read', false, 0, 'keydown'],
] as const) {
  test(`the page follows the questions that the text pushes down ${name}`, async () => {
    await ask(form('a', 'f1'));
    await mount('mobile');
    await open();
    const page = area()!.closest<HTMLElement>('.overlay-scrollbar-container')!;
    const rects = spyOn(dom.HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: InstanceType<typeof dom.HTMLElement>) {
      const rect = new dom.DOMRect();
      const questionsBox = section()!.nextElementSibling;
      if (Object.is(this, questionsBox)) rect.y = (section()!.querySelector('[data-question-mark]') ? 600 : 100) - page.scrollTop;
      if (this.hasAttribute('data-question-mark')) rect.y = 350 - page.scrollTop;
      return rect;
    });
    const release = held();
    await press('Show text');
    if (typing) await act(async () => area()!.querySelector('textarea')!.focus());
    if (acts) await act(async () => { area()!.querySelector('textarea')!.dispatchEvent(new Event(acts, { bubbles: true })); });
    await release();
    expect(page.scrollTop).toBe(scrolled);
    rects.mockRestore();
  });
}

test('a half-typed answer, Escape and the focus work as before with the text open', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await show();
  const box = area()!.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'half');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press('Hide text');
  await press('Show text');
  expect(area()!.querySelector('textarea')!.value).toBe('half');
  const toggle = buttonNamed('Hide text')!;
  toggle.focus();
  await act(async () => { toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(area()).toBeNull();
  await open();
  expect(area()!.querySelector('textarea')!.value).toBe('half');
});

test('a selection that touches the text goes to no composer', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await show();
  const select = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  };
  select(section()!.querySelector('[data-question-text="agent"]')!);
  expect(captureSelectionMarkdownForChat()).toBeNull();
  select(area()!);
  expect(captureSelectionMarkdownForChat()).toBeNull();
  const outside = document.body.appendChild(document.createElement('p'));
  outside.textContent = 'Text of this page';
  select(outside);
  expect(captureSelectionMarkdownForChat()).toContain('Text of this page');
  outside.remove();
});
