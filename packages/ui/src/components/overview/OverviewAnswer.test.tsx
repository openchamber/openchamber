import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { FormField, FormRequest, Session } from '@/lib/opencode/model';
import type { SourceControlBindingRead } from '@/lib/api/types';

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
const { toast } = await import('@/components/ui');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useGlobalSessionStatusStore } = await import('@/sync/global-session-status');
const { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } = await import('@/sync/global-blocking-requests');
const { useConnectionRecoveryStore } = await import('@/components/connection/connectionRecovery');
const { useNodesStore, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { formDraftScope, loadFormDraft, resetFormDrafts } = await import('@/components/chat/formDrafts');
const { ConnectionLostError } = await import('@/sync/connection-lost-error');
const { OverviewPage } = await import('./OverviewView');
const { useReceivedPagesStore } = await import('@/components/chat/sharePages/received/receivedPagesStore');
const { handleEvent, createEventRoutingIndex } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { FormDock } = await import('@/components/chat/FormDock');
const { FormCard } = await import('@/components/chat/FormCard');
const { usePermissionResponse } = await import('@/components/chat/usePermissionResponse');
const sessionActions = await import('@/sync/session-actions');
const { useDirectoryStore } = await import('@/sync/sync-context');
const { registerRuntimeAPIs } = await import('@/contexts/runtimeAPIRegistry');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useDirectoryStore: useWindowDirectoryStore } = await import('@/stores/useDirectoryStore');
const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
const { getSourceControlStatusKey, useGitHubPrStatusStore } = await import('@/stores/useGitHubPrStatusStore');
const { getBoundSourceControlReadContexts } = await import('@/lib/source-control/identity');

afterAll(() => { globalThis.fetch = originalFetch; });

// The chat's field control renders markdown, which needs the sync provider both app shells put around this page.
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

/** The shape a waiting-question form posts. */
const ASKED: [FormField, FormField, FormField] = [
  { key: 'q1', type: 'string', title: 'Branch', description: 'Which branch should this go to?', custom: true, options: [{ value: 'main', label: 'main', description: 'Ship it' }, { value: 'next', label: 'next' }] },
  { key: 'q2', type: 'multiselect', title: 'Checks', description: 'Which checks to run?', custom: true, options: [{ value: 'lint', label: 'lint' }, { value: 'test', label: 'test' }] },
  { key: 'q3', type: 'string', title: 'Note', description: 'Anything to add?' },
];
const form = (sessionID: string, id: string, fields: FormRequest['fields'] = [ASKED[0]], extra: Partial<FormRequest> = {}): FormRequest => (
  { id, sessionID, title: 'Questions', metadata: { kind: 'question' }, fields, ...extra }
);

const ask = (value: FormRequest, directory = '/repo') => act(async () => {
  applyGlobalBlockingRequestEvents(directory, [{ type: 'form.created', properties: { form: value } }]);
});
const settle = (sessionID: string, formID: string) => act(async () => {
  applyGlobalBlockingRequestEvents('/repo', [{ type: 'form.settled', properties: { sessionID, formID } }]);
});

let replies: Array<{ sessionID: string; formID: string; answer: unknown }> = [];
let reply: () => Promise<boolean> = async () => true;
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let left: number;
let toasts: string[] = [];

spyOn(opencodeClient, 'replyToForm').mockImplementation(async (sessionID, formID, answer) => {
  replies.push({ sessionID, formID, answer });
  return reply();
});
spyOn(toast, 'info').mockImplementation((message) => { toasts.push(`info ${String(message)}`); return 1; });
spyOn(toast, 'error').mockImplementation((message) => { toasts.push(`error ${String(message)}`); return 1; });

beforeEach(async () => {
  replies = [];
  toasts = [];
  reply = async () => true;
  left = 0;
  useConfigStore.setState({ isConnected: true });
  useGlobalSessionsStore.getState().applySnapshot([
    session('a', 'Alpha'), session('b', 'Beta'), session('c', 'Gamma'),
    session('a-child', 'Alpha helper', { parentID: 'a' }),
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
  useGlobalSessionStatusStore.setState({ activeSessionIds: new Set() });
  useNodesStore.getState().resetForRuntimeSwitch();
});

const inApp = (children: React.ReactNode, apis = createWebAPIs()) => act(async () => root.render(
  <SyncProvider sdk={sdk} directory="/repo">
    <RuntimeAPIContext.Provider value={apis}>
      <I18nProvider>
        <TooltipProvider>{children}</TooltipProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>
  </SyncProvider>,
));
const mount = (layout: 'page' | 'mobile' = 'page') => inApp(<OverviewPage layout={layout} onLeave={() => { left += 1; }} />);

/** Gives the chat's dock the pending form, as the directory's own store does in the app. */
const ChatStore: React.FC<{ value: FormRequest }> = ({ value }) => {
  const store = useDirectoryStore('/repo', { bootstrap: false });
  React.useLayoutEffect(() => {
    store.setState({ session: [session('a', 'Alpha')], form: { a: [value] } });
  }, [store, value]);
  return null;
};
let closePage = () => {};
/** The chat stays mounted under the page, as in the app. */
const PageOverChat: React.FC<{ chat: React.ReactNode }> = ({ chat }) => {
  const [open, setOpen] = React.useState(true);
  closePage = () => setOpen(false);
  return (
    <>
      <div data-chat>{chat}</div>
      {open ? <OverviewPage layout="page" onLeave={closePage} /> : null}
    </>
  );
};

const buttons = (text: string, within: Element = container) => [...within.querySelectorAll('button')].filter((item) => item.textContent?.trim() === text && !item.closest('.invisible'));
const button = (text: string, within?: Element) => {
  const found = buttons(text, within)[0];
  if (!found) throw new Error(`Missing button ${text}`);
  return found;
};
const option = (label: string) => {
  const found = [...area()!.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((item) => item.textContent?.startsWith(label));
  if (!found) throw new Error(`Missing option ${label}`);
  return found;
};
const area = () => container.querySelector<HTMLElement>('[role="region"]');
const click = (target: HTMLElement) => act(async () => target.click());
const typeInto = async (textarea: HTMLTextAreaElement, text: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, text);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const type = (text: string, box = 0) => typeInto(area()!.querySelectorAll('textarea')[box]!, text);
const chat = () => container.querySelector<HTMLElement>('[data-chat]')!;
const chatBox = (box = 0) => chat().querySelectorAll('textarea')[box]!;
/** The row under `title`: its text and actions. */
const row = (title: string) => {
  const found = [...container.querySelectorAll('.group')].find((item) => item.textContent?.includes(title));
  if (!found) throw new Error(`Missing row ${title}`);
  return found;
};
const titles = () => [...container.querySelectorAll('section')][0]!.textContent!.match(/Alpha|Beta|Gamma/g);

test('one question: shown at rest, answered by choice, and nothing is sent before Submit', async () => {
  await ask(form('a', 'f1'));
  await mount();
  expect(row('Alpha').textContent).toContain('Which branch should this go to?');
  expect(buttons('Submit').length).toBe(0);
  const answer = button('Answer');
  expect(answer.getAttribute('aria-expanded')).toBe('false');
  await click(answer);
  expect(answer.getAttribute('aria-expanded')).toBe('true');
  expect(answer.getAttribute('aria-controls')).toBe(area()!.id);
  expect(document.activeElement === area()).toBe(true);
  expect(area()!.textContent).toContain('Ship it');
  expect(area()!.textContent).not.toContain('from a subagent');
  expect(button('Submit').disabled).toBe(true);
  await click(option('next'));
  expect(replies.length).toBe(0);
  await click(button('Submit'));
  expect(replies).toEqual([{ sessionID: 'a', formID: 'f1', answer: { q1: 'next' } }]);
  expect(Boolean(area())).toBe(false);
  expect(container.textContent).not.toContain('Alpha');
});

test('one question answered by free text', async () => {
  await ask(form('a', 'f1'));
  await mount('mobile');
  await click(button('Answer'));
  await click(button('Other'));
  expect(button('Submit').disabled).toBe(true);
  await type('release/2');
  await click(button('Submit'));
  expect(replies).toEqual([{ sessionID: 'a', formID: 'f1', answer: { q1: 'release/2' } }]);
});

test('three questions: all shown, Submit waits for every one, and the answer carries each key', async () => {
  await ask(form('a', 'f1', ASKED));
  await mount();
  expect(row('Alpha').textContent).toContain('3 questions · Which branch should this go to?');
  await click(button('Answer'));
  for (const field of ASKED) expect(area()!.textContent).toContain(field.description);
  await click(option('main'));
  await click(option('lint'));
  await click(option('test'));
  expect(button('Submit').disabled).toBe(true);
  await type('be quick');
  expect(replies.length).toBe(0);
  await click(button('Submit'));
  expect(replies).toEqual([{ sessionID: 'a', formID: 'f1', answer: { q1: 'main', q2: ['lint', 'test'], q3: 'be quick' } }]);
});

test('a subagent\'s form is shown on its root row, says so, and is sent to the subagent', async () => {
  await ask(form('a-child', 'f1'));
  await mount();
  expect(row('Alpha').textContent).toContain('Which branch should this go to?');
  await click(button('Answer'));
  expect(area()!.textContent).toContain('from a subagent');
  await click(option('main'));
  await click(button('Submit'));
  expect(replies).toEqual([{ sessionID: 'a-child', formID: 'f1', answer: { q1: 'main' } }]);
});

test('what the page cannot answer only offers Open', async () => {
  const boolean = { key: 'ok', type: 'boolean' } as const;
  const unanswerable = [
    form('a', 'hidden', [{ ...boolean, hidden: true }]),
    form('a', 'when', [boolean, { key: 'why', type: 'string', when: [{ key: 'ok', op: 'eq', value: true }] }]),
    form('a', 'consent', [{ key: 'provider', type: 'string', options: [{ value: 'x', label: 'x' }] }], { metadata: { kind: 'websearch.provider' } }),
  ];
  await mount();
  for (const value of unanswerable) {
    await ask(value);
    expect(buttons('Answer').length).toBe(0);
    expect(buttons('Open').length).toBe(1);
    await settle('a', value.id);
  }
  await act(async () => applyGlobalBlockingRequestEvents('/repo', [
    { type: 'permission.asked', properties: { id: 'p', sessionID: 'a-child', action: 'shell', resources: ['rm -rf build'], message: 'Held by safety net · deletes_data' } },
  ]));
  expect(row('Alpha').textContent).toContain('deletes data · Run a command: rm -rf build');
  expect(buttons('Answer').length).toBe(0);
  await click(button('Open'));
  expect(left).toBe(1);
  await act(async () => applyGlobalBlockingRequestEvents('/repo', [{ type: 'session.deleted', properties: { sessionID: 'a-child' } }]));
  await act(async () => {
    const { applyWaitingPageEvent } = await import('@/sync/global-blocking-requests');
    applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 'b', directory: '/repo', page: { id: 'pg', title: 'Pick a layout' } } }, () => '/repo');
  });
  expect(row('Beta').textContent).toContain('Pick a layout');
  expect(buttons('Answer').length).toBe(0);
  expect(replies.length).toBe(0);
});

test('two clicks on Submit send once', async () => {
  let release = () => {};
  reply = () => new Promise((resolve) => { release = () => resolve(true); });
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer'));
  await click(option('main'));
  const submit = button('Submit');
  await act(async () => {
    submit.click();
    submit.click();
  });
  await click(submit);
  expect(replies.length).toBe(1);
  await act(async () => release());
  expect(Boolean(area())).toBe(false);
});

const gone = 'Already answered or no longer there';
const disabled = () => [...area()!.querySelectorAll<HTMLButtonElement>('button[aria-pressed], textarea')].map((item) => item.disabled);
const escapeArea = () => act(async () => { area()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });

test('a form that settles elsewhere leaves its area standing, off, until it is closed', async () => {
  await ask(form('a', 'f1'));
  await ask(form('b', 'f9'));
  await mount();
  for (const close of [() => click(button('Close', area()!)), () => click(button('Answer', row('Alpha'))), escapeArea]) {
    resetFormDrafts();
    await ask(form('a', 'f1'));
    await click(button('Answer', row('Alpha')));
    await click(option('next'));
    const [stood, drawn] = [area()!, row('Alpha').textContent];
    await settle('a', 'f1');
    expect(area() === stood).toBe(true);
    expect([titles(), row('Alpha').textContent]).toEqual([['Alpha', 'Beta'], drawn]);
    expect(area()!.textContent).toContain(gone);
    expect(disabled().every(Boolean)).toBe(true);
    expect(option('next').getAttribute('aria-pressed')).toBe('true');
    expect(button('Submit').disabled).toBe(true);
    await click(button('Submit'));
    await close();
    expect(Boolean(area())).toBe(false);
    expect(titles()).toEqual(['Beta']);
  }
  expect([replies.length, toasts.length]).toEqual([0, 0]);
});

test('the session\'s next form needs its own Answer', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer'));
  await ask(form('a', 'f2'));
  await settle('a', 'f1');
  expect(area()!.textContent).toContain(gone);
  await click(button('Answer'));
  expect(button('Answer').getAttribute('aria-expanded')).toBe('false');
  await click(button('Answer'));
  expect(area()!.textContent).not.toContain(gone);
});

test('while an area is open, new rows go last and a settled row above stays as drawn', async () => {
  await ask(form('a', 'f1'));
  await ask(form('b', 'f2'));
  await mount();
  expect(titles()).toEqual(['Alpha', 'Beta']);
  await click(button('Answer', row('Beta')));
  const drawn = row('Alpha').textContent;
  const open = area();
  await ask(form('c', 'f3'));
  await act(async () => useGlobalSessionsStore.getState().upsertSession(session('c', 'Gamma', { time: { created: NOW, updated: NOW } })));
  await settle('a', 'f1');
  expect(titles()).toEqual(['Alpha', 'Beta', 'Gamma']);
  expect(row('Alpha').textContent).toBe(drawn);
  expect(buttons('Answer', row('Alpha')).length).toBe(0);
  expect(row('Alpha').querySelectorAll('button').length).toBe(1);
  expect(area() === open).toBe(true);
  await click(button('Answer', row('Beta')));
  expect(titles()?.includes('Alpha')).toBe(false);
  expect(titles()?.length).toBe(2);
});

test('a tap that beats the event ends in the same message, once', async () => {
  reply = async () => { throw Object.assign(new Error('settled'), { tag: 'FormAlreadySettledError' }); };
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer'));
  await click(option('main'));
  await click(button('Submit'));
  expect(area()!.textContent).toContain(gone);
  expect(toasts).toEqual([]);
  await click(button('Close', area()!));
  expect(container.textContent).not.toContain('Alpha');
});

test('an area closed while its reply was on the way still says that it was refused', async () => {
  let refuse = () => {};
  reply = () => new Promise((_resolve, reject) => { refuse = () => reject(Object.assign(new Error('settled'), { tag: 'FormAlreadySettledError' })); });
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer'));
  await click(option('main'));
  await click(button('Submit'));
  await escapeArea();
  await act(async () => refuse());
  expect(toasts).toEqual([`info ${gone}`]);
});

test('a lost connection and any other failure keep the area and what was typed', async () => {
  await ask(form('a', 'f1', [ASKED[2]]));
  await mount();
  await click(button('Answer'));
  await type('keep me');
  reply = async () => { throw new ConnectionLostError({ reason: null, everConnected: true }); };
  await click(button('Submit'));
  reply = async () => { throw new Error('boom'); };
  await click(button('Submit'));
  expect(toasts.length).toBe(2);
  expect(toasts[0]).toContain('onnect');
  expect(toasts[1]).toBe('error Could not submit the answer');
  expect(area()!.querySelector('textarea')!.value).toBe('keep me');
  expect(button('Submit').disabled).toBe(false);
});

test('a half-typed answer survives closing and is the chat\'s draft', async () => {
  await ask(form('a', 'f1', [ASKED[2]]));
  await mount();
  await click(button('Answer'));
  await type('half');
  await click(button('Answer'));
  expect(Boolean(area())).toBe(false);
  expect(loadFormDraft(formDraftScope(form('a', 'f1'), '/repo'))?.values.q3?.text).toBe('half');
  await click(button('Answer'));
  expect(area()!.querySelector('textarea')!.value).toBe('half');
});

test('Submit is off while the connection is lost or the machine is offline', async () => {
  const ISLAND = 'a1b2c3d4e5f6';
  const directory = `/nodes/${ISLAND}/home/me/repo`;
  const marks = (reach: 'online' | 'unreachable') => useNodesStore.getState().applyMarks(parseNodeMarks([{
    id: ISLAND, name: 'island', state: 'complete', conflicts: 0, reach, route: 'ssh', slots: null, projects: [],
  }]) ?? []);
  marks('online');
  await ask(form('a', 'f1'), directory);
  await mount();
  await click(button('Answer'));
  await click(option('main'));
  expect(button('Submit').disabled).toBe(false);
  await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: true }));
  expect(button('Submit').disabled).toBe(true);
  expect(area()!.textContent).toContain('Reconnect to submit');
  await act(async () => {
    useConnectionRecoveryStore.setState({ actionsUnavailable: false });
    marks('unreachable');
  });
  expect(button('Submit').disabled).toBe(true);
  expect(area()!.textContent).toContain('island (not reachable)');
});

test('Escape closes the area, returns focus to Answer and goes no further', async () => {
  await ask(form('a', 'f1'));
  await mount();
  let outside = 0;
  const listen = () => { outside += 1; };
  document.addEventListener('keydown', listen);
  const escape = async (target: Element) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => { target.dispatchEvent(event); });
    return event.defaultPrevented;
  };
  for (const from of [() => area()!, () => button('Answer')]) {
    await click(button('Answer'));
    expect(await escape(from())).toBe(true);
    expect(Boolean(area())).toBe(false);
  }
  expect(outside).toBe(0);
  await click(button('Answer'));
  await escape(area()!);
  expect(document.activeElement === button('Answer')).toBe(true);
  expect(await escape(button('Answer'))).toBe(false);
  expect(outside).toBe(1);
  document.removeEventListener('keydown', listen);
});

test('Enter in a text box sends only a complete form, and not from the phone layout', async () => {
  await ask(form('a', 'f1', [ASKED[2]]));
  const enter = (shiftKey: boolean) => act(async () => {
    area()!.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }));
  });
  await mount('mobile');
  await click(button('Answer'));
  await type('line');
  await enter(false);
  expect(replies.length).toBe(0);
  await mount('page');
  await type('');
  await enter(false);
  await type('line');
  await enter(true);
  expect(replies.length).toBe(0);
  await enter(false);
  expect(replies).toEqual([{ sessionID: 'a', formID: 'f1', answer: { q3: 'line' } }]);
});

const TWO: FormRequest['fields'] = [{ key: 'first', type: 'string', title: 'First' }, { key: 'second', type: 'string', title: 'Second' }];
const storedText = (key: string) => loadFormDraft(formDraftScope(form('a', 'f1'), '/repo'))?.values[key]?.text;
const leaveBy = {
  open: () => click(button('Open', area()!)),
  escape: async () => {
    await act(async () => { area()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    await act(async () => closePage());
  },
  close: () => act(async () => closePage()),
};

test('the dock under the page takes what was typed on it, keeps its step, and keeps it after a later edit', async () => {
  for (const leave of Object.values(leaveBy)) {
    resetFormDrafts();
    const value = form('a', 'f1', TWO);
    await ask(value);
    await inApp(
      <PageOverChat key={String(leave)} chat={<><ChatStore value={value} /><FormDock sessionId="a" directory="/repo" hidden={false} /></>} />,
    );
    await click(button('Next', chat()));
    await click(button('Answer'));
    await type('from overview');
    await leave();
    expect(Boolean(area())).toBe(false);
    expect(chat().textContent).toContain('Second');
    await typeInto(chatBox(), 'later');
    expect([storedText('first'), storedText('second')]).toEqual(['from overview', 'later']);
    await click(button('Back', chat()));
    expect(chatBox().value).toBe('from overview');
    await inApp(null);
  }
});

test('the card in the chat takes what was typed on the page, and the page takes what is typed in the chat', async () => {
  for (const leave of Object.values(leaveBy)) {
    resetFormDrafts();
    const value = form('a', 'f1', TWO);
    await ask(value);
    await inApp(<PageOverChat key={String(leave)} chat={<FormCard form={value} inChat directory="/repo" />} />);
    await click(button('Answer'));
    await type('from overview');
    expect(chatBox().value).toBe('from overview');
    await typeInto(chatBox(1), 'from the chat');
    expect(area()!.querySelectorAll('textarea')[1]!.value).toBe('from the chat');
    await leave();
    await typeInto(chatBox(1), 'later');
    expect([chatBox().value, storedText('first'), storedText('second')]).toEqual(['from overview', 'from overview', 'later']);
    await inApp(null);
  }
});

test('a card the timeline kept hidden shows the page\'s answer when it is revealed', async () => {
  const value = form('a', 'f1', TWO);
  await ask(value);
  const card = (mode: 'visible' | 'hidden') => (
    <PageOverChat chat={<React.Activity mode={mode}><FormCard form={value} inChat directory="/repo" /></React.Activity>} />
  );
  await inApp(card('visible'));
  await inApp(card('hidden'));
  await click(button('Answer'));
  await type('while hidden');
  await inApp(card('visible'));
  await act(async () => closePage());
  expect([chatBox().value, storedText('first')]).toEqual(['while hidden', 'while hidden']);
});

/** A permission card of the chat under the page: what listens for the shortcuts. */
const ChatPermission = () => {
  usePermissionResponse({ id: 'p', sessionID: 'b', action: 'shell', resources: ['ls'] });
  return null;
};

test('the permission shortcuts do nothing while the page shows, also where the app does not mark Overview open', async () => {
  const replied = spyOn(sessionActions, 'respondToPermission').mockImplementation(async () => {});
  const press = () => act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', altKey: true, bubbles: true, cancelable: true }));
  });
  await inApp(<PageOverChat chat={<ChatPermission />} />);
  await press();
  expect(replied).toHaveBeenCalledTimes(0);
  await act(async () => closePage());
  await press();
  expect(replied).toHaveBeenCalledTimes(1);
  replied.mockRestore();
});

test('the open row keeps the line and label of the form being answered when another request arrives', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer'));
  const drawn = row('Alpha').textContent;
  await act(async () => applyGlobalBlockingRequestEvents('/repo', [
    { type: 'permission.asked', properties: { id: 'p', sessionID: 'a-child', action: 'shell', resources: ['rm -rf build'] } },
  ]));
  expect(row('Alpha').textContent).toBe(drawn);
  expect(button('Answer').getAttribute('aria-expanded')).toBe('true');
  await click(button('Answer'));
  expect(Boolean(area())).toBe(false);
  expect(row('Alpha').textContent).toContain('asks for permission');
  expect(buttons('Answer').length).toBe(0);
});

test('a page that is briefly not ready leaves no old row behind', async () => {
  await ask(form('a', 'f1'));
  await ask(form('b', 'f2'));
  await mount();
  await click(button('Answer', row('Beta')));
  await settle('a', 'f1');
  expect(titles()).toEqual(['Alpha', 'Beta']);
  await act(async () => useGlobalSessionsStore.setState({ hasLoaded: false, status: 'loading' }));
  expect(Boolean(area())).toBe(false);
  await act(async () => useGlobalSessionsStore.setState({ hasLoaded: true, status: 'ready' }));
  expect(titles()).toEqual(['Beta']);
  expect(Boolean(area())).toBe(true);
});

const unread = () => ({
  time: { created: NOW - 1000, updated: NOW - 1000, idle: NOW - 1000, viewed: 0 },
  metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } },
});
/** A row's second line, if it has one. */
const secondLine = (title: string) => row(title).querySelector('span[title]')?.textContent;

test('while an area is open a row keeps its place and second line, and everything else is live', async () => {
  useGlobalSessionsStore.getState().upsertSession(session('c', 'Gamma', unread()));
  await ask(form('a', 'f1'));
  await ask(form('b', 'f2'));
  await mount();
  await click(button('Answer', row('Alpha')));
  expect(secondLine('Gamma')).toBeUndefined();
  await ask(form('c', 'f3'));
  expect(row('Gamma').textContent).toContain('asks a question');
  expect(buttons('Answer', row('Gamma')).length).toBe(1);
  expect(secondLine('Gamma')).toBeUndefined();
  await act(async () => {
    applyGlobalBlockingRequestEvents('/repo', [{ type: 'permission.asked', properties: { id: 'p', sessionID: 'b', action: 'shell', resources: ['ls'] } }]);
    useGlobalSessionsStore.getState().upsertSession(session('b', 'Beta renamed', unread()));
  });
  expect(row('Beta renamed').textContent).toContain('asks for permission');
  expect(secondLine('Beta renamed')).toBe('Run a command: ls');
  expect(buttons('Open', row('Beta renamed')).length).toBe(1);
  await act(async () => applyGlobalBlockingRequestEvents('/repo', [{ type: 'permission.replied', properties: { sessionID: 'b', requestID: 'p' } }]));
  await settle('b', 'f2');
  expect(row('Beta renamed').textContent).not.toContain('asks');
  expect(row('Beta renamed').querySelector('[data-session-activity-indicator="unread"]') !== null).toBe(true);
  const hidden = () => row('Beta renamed').querySelector('span[title]')!.classList.contains('invisible');
  expect([secondLine('Beta renamed'), hidden()]).toEqual(['Which branch should this go to?', true]);
  await ask(form('b', 'f4', [ASKED[1]]));
  expect([secondLine('Beta renamed'), hidden()]).toEqual(['Which checks to run?', false]);
  await settle('b', 'f4');
  expect([secondLine('Beta renamed'), hidden()]).toEqual(['Which checks to run?', true]);
  await click(button('Answer', row('Alpha')));
  expect(secondLine('Gamma')).toBe('Which branch should this go to?');
  expect(secondLine('Beta renamed')).toBeUndefined();
});

test('on the phone a title has its own line, what belongs to it goes below, and desktop keeps one line', async () => {
  await ask(form('a', 'f1'));
  await mount('mobile');
  const lines = () => [...row('Alpha').querySelector('button')!.children].map((line) => line.textContent);
  expect([lines()[0], lines()[2]]).toEqual(['Alpha', 'Which branch should this go to?']);
  expect(lines()[1]).toContain('asks a question');
  expect(lines()[1]).not.toContain('Alpha');
  // What the session does keeps its width; the names beside it give way.
  const status = [...row('Alpha').querySelectorAll('span')].find((span) => span.textContent === 'asks a question' && !span.firstElementChild);
  expect(status?.className).toContain('shrink-0');
  // The time is on that line but outside the group that gives way.
  expect(status?.parentElement?.textContent).toBe('asks a question');
  expect(lines()[1]).not.toBe('asks a question');
  expect(row('Alpha').querySelector('span[title]')!.className).toContain('line-clamp-2');
  expect(row('Alpha').children.length).toBe(2);
  await mount('page');
  expect(lines()).toEqual(['Alphaasks a question', 'Which branch should this go to?']);
  expect(row('Alpha').querySelector('span[title]')!.className).toContain('truncate');
  expect(row('Alpha').children.length).toBe(3);
});

test('on the phone a clean-up row keeps its project name out of the part that gives way', async () => {
  const user = { provider: 'github' as const, instance: 'github.com', id: 'u', username: 'me' };
  const endpoint = { displayUrl: 'https://github.com/team/shop', fingerprint: 'fetch' };
  const read: SourceControlBindingRead = {
    status: 'bound', revision: 1,
    repository: { repositoryId: 'shop', configRevision: 'config', bare: false, remotes: [{ name: 'origin', fetch: endpoint, push: endpoint }] },
    binding: {
      repositoryId: 'shop', configRevision: 'config', revision: 1, state: 'bound', remotes: [], auxiliary: [],
      providers: [{ provider: 'github', instance: 'github.com', accountId: 'me', primaryRemote: 'origin', readiness: 'ready', endpoint }],
    },
  };
  const context = getBoundSourceControlReadContexts(read, '/shop-feature')[0]!;
  const key = getSourceControlStatusKey(context, 'feature');
  const web = createWebAPIs();
  let sawBinding = () => {};
  let sawLog = () => {};
  const bindingRead = new Promise<void>((resolve) => { sawBinding = resolve; });
  const logRead = new Promise<void>((resolve) => { sawLog = resolve; });
  // The server knows the project, so a settings read or save that lands during the test keeps it.
  const projects = [{ id: 'shop', path: '/shop' }];
  const apis = {
    ...web,
    settings: { ...web.settings, load: async () => ({ settings: { projects }, source: 'web' as const }), save: async () => ({ projects }) },
    sourceControl: {
      ...web.sourceControl,
      repositoryBinding: async (directory: string) => {
        if (directory === '/shop-feature') sawBinding();
        return read;
      },
    },
    git: {
      ...web.git,
      worktree: web.git.worktree && { ...web.git.worktree, list: async () => [{ head: 'h', name: 'feature', branch: 'feature', path: '/shop-feature' }] },
      getGitStatus: async () => ({ current: 'feature', tracking: 'origin/feature', ahead: 0, behind: 0, files: [], isClean: true }),
      getGitLog: async () => {
        sawLog();
        return { all: [], total: 1, latest: { hash: 'h', date: '2020-01-01T00:00:00Z', message: '', refs: '', body: '', author_name: '', author_email: '', filesChanged: 0, insertions: 0, deletions: 0, parents: [] } };
      },
    },
  };
  const before = [useProjectsStore.getState(), useSourceControlAuthStore.getState(), useGitHubPrStatusStore.getState()] as const;
  registerRuntimeAPIs(apis);
  useProjectsStore.setState({ projects });
  useSourceControlAuthStore.setState({
    entries: {
      [getSourceControlAuthKey(context)]: {
        isLoading: false, hasChecked: true,
        status: {
          provider: 'github', instance: 'github.com', status: 'connected', connected: true, user,
          accounts: [{ id: 'me', credentialId: 'c', credentialRevision: 1, providerUserId: 'u', providerUserStatus: 'available', user, current: true, source: 'pat', status: 'valid' }],
        },
      },
    },
  });
  useGitHubPrStatusStore.getState().ensureEntry(key);
  useGitHubPrStatusStore.setState((state) => ({
    entries: { ...state.entries, [key]: { ...state.entries[key]!, status: { connected: true, changeRequest: null }, isInitialStatusResolved: true } },
  }));
  try {
    await inApp(<OverviewPage layout="mobile" onLeave={() => undefined} />, apis);
    // Outside act, so that React runs the effects that start these reads; then flush what they set.
    await Promise.all([bindingRead, logRead]);
    await act(async () => {});
    const reason = [...row('feature').querySelectorAll('span')].find((span) => span.textContent === 'no PR, untouched for 2 weeks' && !span.firstElementChild)!;
    const name = [...row('feature').querySelectorAll('span')].find((span) => span.textContent === 'shop' && !span.firstElementChild)!;
    const group = reason.parentElement!;
    expect([group.parentElement!.contains(name), group.contains(name)]).toEqual([true, false]);
  } finally {
    registerRuntimeAPIs(null);
    useProjectsStore.setState(before[0]);
    useSourceControlAuthStore.setState(before[1]);
    useGitHubPrStatusStore.setState(before[2]);
  }
});

test('on the phone the area has no scroll box of its own, so the page scrolls and Submit follows the questions', async () => {
  await ask(form('a', 'f1', [ASKED[2]]));
  const boxed = () => Boolean(area()!.querySelector('.max-h-\\[50vh\\]'));
  await mount('page');
  await click(button('Answer'));
  expect(boxed()).toBe(true);
  await mount('mobile');
  expect(boxed()).toBe(false);
  expect(area()!.children[0]!.querySelector('textarea') !== null).toBe(true);
  expect(area()!.children[1]!.textContent).toContain('Submit');
});

const posted = (title: string) => form('a', 'f1', [ASKED[2]], { title, metadata: { kind: 'question', tool: { messageID: 'm', id: 'call' } } });
const deliver = (event: Parameters<typeof handleEvent>[1]) => act(async () => {
  handleEvent('/repo', event, getSyncChildStores(), createEventRoutingIndex(), getRuntimeKey());
});
const arrive = (value: FormRequest) => deliver({ type: 'form.created', properties: { form: value } });

test('a half-typed answer survives the same question posted again, and not another under its id', async () => {
  await mount();
  await arrive(posted('Questions'));
  await click(button('Answer'));
  await type('half');
  await click(button('Answer'));
  for (const [title, kept] of [['Questions', 'half'], ['Another question', '']] as const) {
    await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
    await arrive(posted(title));
    await click(button('Answer'));
    expect(area()!.querySelector('textarea')!.value).toBe(kept);
    await click(button('Answer'));
  }
});

test('the count agrees with the list while a row is there only for its open area', async () => {
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer'));
  await settle('a', 'f1');
  expect(container.textContent).toContain('1 needs you');
  expect(container.textContent).not.toContain('Nothing needs you');
  await click(button('Close', area()!));
  expect(container.textContent).toContain('Nothing needs you');
});

test('an area that went off works again when its form returns with the same id and fields', async () => {
  await mount();
  await arrive(posted('Questions'));
  await click(button('Answer'));
  await type('half');
  await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
  expect([area()!.textContent?.includes(gone), disabled()]).toEqual([true, [true]]);
  await arrive(posted('Questions'));
  expect([area()!.textContent?.includes(gone), disabled(), button('Submit').disabled]).toEqual([false, [false], false]);
  expect(area()!.querySelector('textarea')!.value).toBe('half');
  await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
  await arrive(form('a', 'f1', [{ ...ASKED[2], description: 'Another question?' }]));
  expect([area()!.textContent?.includes(gone), disabled()]).toEqual([true, [true]]);
  await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
  await arrive(posted('Questions'));
  await type('half and more');
  await click(button('Submit'));
  expect(replies).toEqual([{ sessionID: 'a', formID: 'f1', answer: { q3: 'half and more' } }]);
});

test('a form replaced under its id while its area is open turns the area off, and the new one starts empty from its own Answer', async () => {
  const asked = { key: 'q1', type: 'string', title: 'Branch', description: 'Which branch should this go to?', custom: true, options: [{ value: 'main', label: 'main', description: 'Ship it' }, { value: 'next', label: 'next' }] } satisfies FormField;
  const changed: Array<[string, FormRequest]> = [
    ['wording', form('a', 'f1', [{ ...asked, description: 'Which branch should be deleted?' }])],
    ['title', form('a', 'f1', [asked], { title: 'Delete a branch' })],
    ['options', form('a', 'f1', [{ ...asked, options: [{ value: 'main', label: 'main', description: 'Drop it' }, { value: 'next', label: 'next' }] }])],
    ['default', form('a', 'f1', [{ ...asked, default: 'next' }])],
    ['limits', form('a', 'f1', [{ ...asked, maxLength: 3 }])],
  ];
  await mount();
  for (const [what, next] of changed) {
    resetFormDrafts();
    await arrive(form('a', 'f1'));
    await click(button('Answer'));
    await click(option('main'));
    await arrive(form('a', 'f1'));
    expect([what, button('Submit').disabled]).toEqual([what, false]);
    await arrive(next);
    expect([what, area()!.textContent?.includes(gone), disabled().every(Boolean), button('Submit').disabled]).toEqual([what, true, true, true]);
    expect(option('main').getAttribute('aria-pressed')).toBe('true');
    await click(button('Submit'));
    expect(replies).toEqual([]);
    await click(button('Close', area()!));
    await click(button('Answer'));
    expect([what, area()!.textContent?.includes(gone), option('main').getAttribute('aria-pressed')]).toEqual([what, false, 'false']);
    expect(option('next').getAttribute('aria-pressed')).toBe(String(what === 'default'));
    if (what === 'wording') expect(area()!.textContent).toContain('Which branch should be deleted?');
    if (what !== 'limits') {
      await click(button('Answer'));
      await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
    }
  }
  // Last, because a sent answer makes the page ignore clicks for a moment.
  await click(option('next'));
  await click(button('Submit'));
  expect(replies).toEqual([{ sessionID: 'a', formID: 'f1', answer: { q1: 'next' } }]);
});

test('a reply that ends after another form took its id leaves the new form and what is typed for it', async () => {
  const titled = (title: string) => form('a', 'f1', [ASKED[2]], { title });
  const settledError = () => Object.assign(new Error('settled'), { tag: 'FormAlreadySettledError' });
  for (const refused of [false, true]) {
    resetFormDrafts();
    let end = () => {};
    reply = () => new Promise((resolve, reject) => { end = () => (refused ? reject(settledError()) : resolve(true)); });
    await arrive(titled('Old'));
    await inApp(<PageOverChat key={String(refused)} chat={<FormCard form={titled('Old')} inChat directory="/repo" />} />);
    await click(button('Answer'));
    await type('for the old one');
    await click(button('Submit', area()!));
    await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
    await arrive(titled('New'));
    await inApp(<PageOverChat key={String(refused)} chat={<FormCard form={titled('New')} inChat directory="/repo" />} />);
    await click(button('Answer'));
    await click(button('Answer'));
    await type('for the new one');
    await act(async () => end());
    expect([area()?.querySelector('textarea')?.value, area()?.textContent?.includes(gone), storedText('q3')]).toEqual(['for the new one', false, 'for the new one']);
    expect(chatBox().value).toBe('for the new one');
    await inApp(null);
    await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
  }
});

test('a card in the chat whose reply ends after another form took its id shows the new form', async () => {
  const titled = (title: string) => form('a', 'f1', [ASKED[2]], { title });
  let end = () => {};
  reply = () => new Promise((resolve) => { end = () => resolve(true); });
  await inApp(<div data-chat><FormCard form={titled('Old')} inChat directory="/repo" /></div>);
  await typeInto(chatBox(), 'for the old one');
  await click(button('Submit'));
  await inApp(<div data-chat><FormCard form={titled('New')} inChat directory="/repo" /></div>);
  await act(async () => end());
  expect([chat().textContent?.includes('New'), chatBox()?.value]).toEqual([true, '']);
});

test('the chat under the page drops the old answer with the old question, and keeps one already typed for the new', async () => {
  const titled = (title: string) => form('a', 'f1', [{ key: 'first', type: 'string', title }]);
  const [old, next] = [titled('First'), titled('Changed')];
  const chats = {
    dock: (value: FormRequest) => <><ChatStore value={value} /><FormDock sessionId="a" directory="/repo" hidden={false} /></>,
    card: (value: FormRequest) => <FormCard form={value} inChat directory="/repo" />,
  };
  for (const [name, render] of Object.entries(chats)) {
    for (const typed of ['', 'for the new one']) {
      resetFormDrafts();
      await ask(old);
      const show = (value: FormRequest) => inApp(<PageOverChat key={name + typed} chat={render(value)} />);
      await show(old);
      await typeInto(chatBox(), 'for the old one');
      await ask(next);
      if (typed) {
        await click(button('Answer'));
        expect(area()!.querySelector('textarea')!.value).toBe('');
        await type(typed);
      }
      await show(next);
      expect([name, chat().textContent?.includes('Changed'), chatBox().value, storedText('first')]).toEqual([name, true, typed, typed]);
      await inApp(null);
    }
  }
});

test('a late event for a form the user just answered does not switch its area on again', async () => {
  let release = () => {};
  reply = () => new Promise((resolve) => { release = () => resolve(true); });
  await mount();
  await arrive(posted('Questions'));
  await click(button('Answer'));
  await type('done');
  await click(button('Submit'));
  await deliver({ type: 'form.settled', properties: { sessionID: 'a', formID: 'f1' } });
  await arrive(posted('Questions'));
  expect([disabled(), button('Submit').disabled]).toEqual([[true], true]);
  await click(button('Submit'));
  await act(async () => release());
  expect([Boolean(area()), replies.length]).toEqual([false, 1]);
  await arrive(posted('Questions'));
  expect([Boolean(area()), replies.length]).toEqual([false, 1]);
});

const rowButton = (title: string) => row(title).querySelector('button')!;

test('a tap that follows an accepted reply opens nothing for half a second', async () => {
  let now = Math.ceil(performance.now());
  const clock = spyOn(performance, 'now').mockImplementation(() => now);
  useReceivedPagesStore.setState({ waitingForAnswer: [{
    receivedId: 'r', shareId: null, host: 'relay', status: 'open', kind: 'page', wantsAnswer: true, expiresAt: null, attemptsLeft: null, opened: true,
    title: 'Shared plan', via: 'account', sender: { label: 'Ann', contact: 'unconfirmed' }, createdAt: NOW, answer: null,
  }] });
  await ask(form('a', 'f1'));
  await ask(form('b', 'f2'));
  await act(async () => applyGlobalBlockingRequestEvents('/repo', [{ type: 'permission.asked', properties: { id: 'p', sessionID: 'c', action: 'shell', resources: ['ls'] } }]));
  await mount('mobile');
  await click(button('Answer', row('Alpha')));
  await click(option('main'));
  await click(button('Submit'));
  expect(Boolean(area())).toBe(false);
  now += 499;
  await click(rowButton('Beta'));
  await click(rowButton('Shared plan'));
  await click(button('Open', row('Gamma')));
  await click(button('Answer', row('Beta')));
  expect([left, Boolean(area())]).toEqual([0, false]);
  now += 1;
  await click(rowButton('Beta'));
  expect(left).toBe(1);
  clock.mockRestore();
  useReceivedPagesStore.setState({ waitingForAnswer: [] });
});

test('after Close, Answer or Escape a tap opens at once', async () => {
  await ask(form('b', 'f2'));
  await mount();
  const closeBy = [
    async () => { await settle('a', 'f1'); await click(button('Close', area()!)); },
    () => click(button('Answer', row('Alpha'))),
    escapeArea,
  ];
  for (const [index, close] of closeBy.entries()) {
    await ask(form('a', 'f1'));
    await click(button('Answer', row('Alpha')));
    await close();
    await click(rowButton('Beta'));
    expect([Boolean(area()), left]).toEqual([false, index + 1]);
  }
});

test('when the answered question was the only one, a tap on the row that moves up does nothing for half a second', async () => {
  let now = Math.ceil(performance.now());
  const clock = spyOn(performance, 'now').mockImplementation(() => now);
  const marked = spyOn(sessionActions, 'setSessionWorkState').mockImplementation(async () => null);
  useGlobalSessionsStore.getState().upsertSession(session('b', 'Beta', { metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } } }));
  await ask(form('a', 'f1'));
  await mount('mobile');
  await click(button('Answer'));
  await click(option('main'));
  await click(button('Submit'));
  expect(container.textContent).not.toContain('Alpha');
  now += 499;
  await click(rowButton('Beta'));
  await click(button('Mark done', row('Beta')));
  expect([left, marked.mock.calls.length]).toEqual([0, 0]);
  now += 1;
  await click(rowButton('Beta'));
  await click(button('Mark done', row('Beta')));
  expect([left, marked.mock.calls.length]).toEqual([1, 1]);
  clock.mockRestore();
  marked.mockRestore();
});

const guessedWait = (id: string, title: string, updated: number, work: Record<string, number | string> = { state: 'open', openedAt: 1 }) => session(id, title, {
  time: { created: NOW - 9000, updated, idle: NOW - 2000, viewed: NOW - 1000 },
  metadata: { openchamber: {
    work,
    turnSigns: { forMessageID: 'msg_w', at: NOW - 2000, waits_reader: true },
    assist: { recap: `Recap of ${title}`, forMessageID: 'msg_w', generatedAt: NOW - 2000 },
  } },
});

test('a guessed wait marked done under an open area keeps its place, and a second tap there reaches no neighbor', async () => {
  const marked = spyOn(sessionActions, 'setSessionWorkState').mockImplementation(async (id) => {
    useGlobalSessionsStore.getState().upsertSession(guessedWait(id, 'Beta', NOW - 2000, { state: 'done', doneAt: NOW }));
    return null;
  });
  for (const [index, layout] of (['page', 'mobile'] as const).entries()) {
    await act(async () => useGlobalSessionsStore.getState().applySnapshot([
      session('a', 'Alpha'), guessedWait('b', 'Beta', NOW - 2000), guessedWait('c', 'Gamma', NOW - 3000),
    ], [], 'ready'));
    await ask(form('a', 'f1', [ASKED[2]]));
    await mount(layout);
    expect(titles()).toEqual(['Alpha', 'Beta', 'Beta', 'Gamma', 'Gamma']);
    await click(button('Answer'));
    await type('half');
    const [beta, stood, drawn] = [row('Beta'), area()!, row('Beta').textContent];
    const needYou = (count: number) => expect(container.textContent).toContain(`${count} need you`);
    needYou(3);
    const done = button('Mark done', beta);
    await click(done);
    expect(marked.mock.calls.map(([id]) => id)).toEqual(Array(index + 1).fill('b'));
    expect([row('Beta') === beta, beta.textContent, titles()?.length]).toEqual([true, drawn, 5]);
    expect(beta.classList.contains('invisible')).toBe(true);
    needYou(2);
    expect([buttons('Mark done', beta).length, buttons('Open', beta).length]).toEqual([0, 0]);
    await act(async () => { beta.dispatchEvent(new Event('click', { bubbles: true })); });
    expect([marked.mock.calls.length, left, area() === stood, area()!.querySelector('textarea')!.value]).toEqual([index + 1, 0, true, 'half']);
    // The neighbor stays live, and closing the area lets the finished row go.
    expect(buttons('Mark done', row('Gamma')).length).toBe(1);
    await escapeArea();
    expect(titles()).toEqual(['Alpha', 'Gamma', 'Gamma']);
    expect([replies.length, left]).toEqual([0, 0]);
    await settle('a', 'f1');
    resetFormDrafts();
  }
  marked.mockRestore();
});

test('a held row whose session is marked done from Looks done stays empty until the session needs the user again', async () => {
  const marked = spyOn(sessionActions, 'setSessionWorkState').mockImplementation(async (id) => {
    useGlobalSessionsStore.getState().upsertSession(guessedWait(id, 'Beta', NOW - 2000, { state: 'done', doneAt: NOW }));
    return null;
  });
  await act(async () => useGlobalSessionsStore.getState().applySnapshot([
    session('a', 'Alpha'), guessedWait('b', 'Beta', NOW - 2000),
  ], [], 'ready'));
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer'));
  const betas = () => [...container.querySelectorAll('.group')].filter((item) => item.textContent?.includes('Beta'));
  const hidden = () => betas().map((item) => item.classList.contains('invisible'));
  await act(async () => useGlobalSessionsStore.getState().upsertSession(
    session('b', 'Beta', { metadata: { openchamber: { work: { state: 'open', openedAt: 1, suggestDoneAt: NOW } } } }),
  ));
  expect(hidden()).toEqual([true, false]);
  await click(button('Mark done', betas()[1]));
  expect(hidden()).toEqual([true]);
  expect(container.textContent).toContain('1 needs you');
  await ask(form('b', 'f2'));
  expect(hidden()).toEqual([false]);
  expect(container.textContent).toContain('2 need you');
  marked.mockRestore();
});

test('a session that seems to wait again while its own area is open is not marked done until the area closes', async () => {
  await act(async () => useGlobalSessionsStore.getState().applySnapshot([
    guessedWait('a', 'Alpha', NOW - 1000), guessedWait('b', 'Beta', NOW - 2000), guessedWait('c', 'Gamma', NOW - 3000),
  ], [], 'ready'));
  await ask(form('a', 'f1', [ASKED[2]]));
  await mount();
  await click(button('Answer'));
  await type('half');
  await settle('a', 'f1');
  expect(row('Alpha').textContent).toContain('asks a question');
  expect(buttons('Mark done', row('Alpha')).length).toBe(0);
  const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
  await click(button('Mark all done'));
  expect(dialog().textContent).toContain('Mark 2 sessions done?');
  expect(dialog().textContent).not.toContain('Alpha');
  await click(button('Cancel', dialog()));
  await click(button('Close', area()!));
  expect(row('Alpha').textContent).toContain('seems to wait for you');
  expect(buttons('Mark done', row('Alpha')).length).toBe(1);
  await click(button('Mark all done'));
  expect(dialog().textContent).toContain('Mark 3 sessions done?');
  await click(button('Cancel', dialog()));
});

test('a held row whose session starts running shows and counts once, and the header button adds no height', async () => {
  await act(async () => useGlobalSessionsStore.getState().applySnapshot([
    session('a', 'Alpha'), guessedWait('b', 'Beta', NOW - 2000), guessedWait('c', 'Gamma', NOW - 3000), session('d', 'Delta'),
  ], [], 'ready'));
  await ask(form('a', 'f1'));
  await ask(form('d', 'f2'));
  await mount('mobile');
  const header = () => button('Mark all done').parentElement!;
  expect(header().classList.contains('h-0')).toBe(true);
  await click(button('Answer', row('Alpha')));
  const open = area();
  const rows = (title: string) => [...container.querySelectorAll('.group')]
    .filter((item) => item.textContent?.includes(title)).map((item) => item.classList.contains('invisible'));
  // One row only guessed a wait, the other had a question answered elsewhere.
  await settle('d', 'f2');
  await act(async () => useGlobalSessionStatusStore.setState({ activeSessionIds: new Set(['b', 'd']) }));
  expect([rows('Beta'), rows('Delta'), rows('Gamma')]).toEqual([[true, false], [true, false], [false]]);
  expect(container.textContent).toContain('2 need you');
  expect(container.textContent).toContain('2 running');
  expect(area() === open).toBe(true);
});

test('a held row moved into a closed project group stays until that group opens', async () => {
  const work = { openchamber: { work: { state: 'open', openedAt: 1 } } };
  await act(async () => useGlobalSessionsStore.getState().applySnapshot([
    session('a', 'Alpha'), { ...guessedWait('b', 'Beta', NOW - 2000), directory: '/other' }, session('c', 'Gamma', { metadata: work }),
  ], [], 'ready'));
  await ask(form('a', 'f1'));
  await mount();
  await click(button('Answer', row('Alpha')));
  const open = area();
  await act(async () => useGlobalSessionsStore.getState().upsertSession(session('b', 'Beta', { directory: '/other', metadata: work })));
  const betas = () => [...container.querySelectorAll('.group')]
    .filter((item) => item.textContent?.includes('Beta')).map((item) => item.classList.contains('invisible'));
  expect(betas()).toEqual([false]);
  expect(container.textContent).toContain('2 need you');
  await click([...container.querySelectorAll('button')].find((item) => item.textContent === 'other')!);
  expect(betas()).toEqual([true, false]);
  expect(container.textContent).toContain('1 needs you');
  expect(area() === open).toBe(true);
});

const LINKED: FormRequest['fields'] = [{ key: 'q1', type: 'string', description: 'See [the notes](docs/notes.md) and [the site](https://example.com/a).' }];
// The markdown renderer is lazy, so the link arrives when its module does.
const linkIn = async (text: string) => {
  let link: HTMLAnchorElement | undefined;
  await act(() => new Promise<void>((resolve) => {
    const find = () => {
      link = [...area()!.querySelectorAll('a')].find((item) => item.textContent === text);
      if (link) resolve();
      return link;
    };
    const observer = new MutationObserver(() => { if (find()) observer.disconnect(); });
    if (!find()) observer.observe(area()!, { childList: true, subtree: true });
  }));
  return link!;
};
/** Clicks a link and waits for the panel it opens. */
const follow = async (text: string) => {
  const link = await linkIn(text);
  await act(() => new Promise<void>((resolve) => {
    const unsubscribe = useUIStore.subscribe((state) => {
      if (Object.keys(state.contextPanelByDirectory).length === 0) return;
      unsubscribe();
      resolve();
    });
    link.click();
  }));
};
// The window behind the page is on /repo; Beta asks from `directory`. A test that must not inherit
// the folder an earlier one navigated to names a session id of its own.
const askFrom = async (directory: string, id = 'b', layout: 'page' | 'mobile' = 'page') => {
  await act(async () => useGlobalSessionsStore.getState()
    .applySnapshot([session('a', 'Alpha'), session(id, 'Beta', { directory })], [], 'ready'));
  useUIStore.setState({ contextPanelByDirectory: {}, pendingFileFocusPath: null });
  await ask(form(id, 'f1', LINKED), directory || '/repo');
  await mount(layout);
  await act(async () => useWindowDirectoryStore.setState({ currentDirectory: '/repo' }));
  await click(button('Answer', row('Beta')));
};
const windowDirectory = useWindowDirectoryStore.getState().currentDirectory;
const panelTabs = () => Object.entries(useUIStore.getState().contextPanelByDirectory)
  .flatMap(([directory, panel]) => panel.tabs.map((tab) => [directory, tab.mode, tab.targetPath]));

afterEach(() => {
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  useWindowDirectoryStore.setState({ currentDirectory: windowDirectory });
  useUIStore.setState({ contextPanelByDirectory: {}, pendingFileFocusPath: null, openLinksInBrowserPanel: false });
});

test('a file link opens the asking session\'s file, beside the page in the panel on screen', async () => {
  await askFrom('/other');
  await follow('the notes');
  expect(panelTabs()).toEqual([['/repo', 'file', '/other/docs/notes.md']]);
  expect(left).toBe(0);
});

test('on the phone, whose page covers the files, a file link leaves for the asking session', async () => {
  await askFrom('/other', 'b', 'mobile');
  await follow('the notes');
  expect(panelTabs()).toEqual([['/other', 'file', '/other/docs/notes.md']]);
  expect(left).toBe(1);
});

test('a file link to another machine leaves for the asking session, whose panel can show it', async () => {
  const directory = '/nodes/a1b2c3d4e5f6/home/me/other';
  await askFrom(directory);
  await follow('the notes');
  expect(panelTabs()).toEqual([[directory, 'file', `${directory}/docs/notes.md`]]);
  expect([left, useSessionUIStore.getState().currentSessionId]).toEqual([1, 'b']);
});

test('a web link still opens in the panel on screen', async () => {
  Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
  try {
    await askFrom('/other');
    useUIStore.setState({ openLinksInBrowserPanel: true });
    await follow('the site');
    expect(panelTabs().map(([directory, mode]) => [directory, mode])).toEqual([['/repo', 'browser']]);
  } finally {
    Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
  }
});

test('with no known folder a file link is not a link', async () => {
  await askFrom('', 'nowhere');
  // Plain text at once: not the renderer's stand-in while it loads.
  expect(area()!.textContent).toContain('[the notes](docs/notes.md)');
  expect(area()!.querySelector('[data-chat-quote-pending]')).toBeNull();
  expect(area()!.querySelectorAll('a').length).toBe(0);
  expect(panelTabs()).toEqual([]);
});

/** Beta's subagent asks from a folder of its own, such as a worktree. */
const askFromSubagent = async (parent: string, child: string, layout: 'page' | 'mobile') => {
  await act(async () => useGlobalSessionsStore.getState().applySnapshot([
    session('a', 'Alpha'), session('b', 'Beta', { directory: parent }), session('b-child', 'Helper', { parentID: 'b', directory: child }),
  ], [], 'ready'));
  useUIStore.setState({ contextPanelByDirectory: {}, pendingFileFocusPath: null });
  await ask(form('b-child', 'f1', LINKED), child);
  await mount(layout);
  await act(async () => useWindowDirectoryStore.setState({ currentDirectory: '/repo' }));
  await click(button('Answer', row('Beta')));
};

// Leaving Overview lands on the parent's chat, so the tab has to be under that chat's folder to be seen:
// the folder it has at the click, which may not be the one it had when the answer opened.
// Folders on a machine are admitted, so the chat is selected at once, as for a registered project.
test('a subagent\'s file link that leaves Overview opens under the folder of the chat it lands on', async () => {
  const [before, moved, child] = ['other', 'moved', 'other-worktree'].map((name) => `/nodes/a1b2c3d4e5f6/home/me/${name}`);
  for (const layout of ['mobile', 'page'] as const) {
    left = 0;
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
    await askFromSubagent(before!, child!, layout);
    await act(async () => useGlobalSessionsStore.getState().upsertSession(session('b', 'Beta', { directory: moved })));
    await follow('the notes');
    expect([useSessionUIStore.getState().currentSessionId, useSessionUIStore.getState().currentSessionDirectory]).toEqual(['b', moved]);
    expect(panelTabs()).toEqual([[moved, 'file', `${child}/docs/notes.md`]]);
    expect(left).toBe(1);
    await inApp(null);
    resetGlobalBlockingRequests();
  }
});

test('a folder that becomes known or changes while the answer is open counts, and the draft stays', async () => {
  await askFrom('', 'late');
  await type('half');
  const box = area()!.querySelector('textarea')!;
  box.focus();
  expect(area()!.querySelectorAll('a').length).toBe(0);
  for (const directory of ['/late', '/moved']) {
    expect(document.activeElement === box).toBe(true);
    await act(async () => useGlobalSessionsStore.getState().upsertSession(session('late', 'Beta', { directory })));
    expect(document.activeElement === box).toBe(true);
    useUIStore.setState({ contextPanelByDirectory: {} });
    await follow('the notes');
    expect(panelTabs()).toEqual([['/repo', 'file', `${directory}/docs/notes.md`]]);
  }
  expect(area()!.querySelector('textarea')!.value).toBe('half');
});
