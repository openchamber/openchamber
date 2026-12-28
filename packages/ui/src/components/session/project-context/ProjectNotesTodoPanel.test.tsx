import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { z } from 'zod';
import type { fetchProjectContext, ProjectNote } from '@/lib/projectContextApi';
import type { RuntimeAPIs } from '@/lib/api/types';

class TestEventSource {
  static CLOSED = 2;
  static instances: TestEventSource[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { TestEventSource.instances.push(this); }
  close() { this.readyState = TestEventSource.CLOSED; }
}

const browser = new Window({ url: 'http://runtime.test' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: browser,
  document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  HTMLElement: browser.HTMLElement,
  Element: browser.Element,
  Node: browser.Node,
  Text: browser.Text,
  NodeList: browser.NodeList,
  customElements: browser.customElements,
  sessionStorage: browser.sessionStorage,
  HTMLAnchorElement: browser.HTMLAnchorElement,
  HTMLButtonElement: browser.HTMLButtonElement,
  HTMLDivElement: browser.HTMLDivElement,
  HTMLImageElement: browser.HTMLImageElement,
  DocumentFragment: browser.DocumentFragment,
  Range: browser.Range,
  DOMParser: browser.DOMParser,
  IntersectionObserver: browser.IntersectionObserver,
  HTMLInputElement: browser.HTMLInputElement,
  HTMLTextAreaElement: browser.HTMLTextAreaElement,
  PointerEvent: browser.PointerEvent,
  ResizeObserver: browser.ResizeObserver,
  MutationObserver: browser.MutationObserver,
  EventSource: TestEventSource,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

type Context = Awaited<ReturnType<typeof fetchProjectContext>>;
const emptyContext = (): Context => ({ notes: [], todos: [], plans: [], sharedPlansDir: null, sharedPlansError: null, notesTodosStore: 'local' });
const peerNote: ProjectNote = {
  id: 'peer-note', body: 'Peer note', source: 'manual', pinned: false, createdAt: 1, updatedAt: 1,
};
let serverContext = emptyContext();
let readFailed = false;
let readContext = async (): Promise<Response> => Response.json(serverContext);
let reads = 0;
let planRaw = '';
const noteWrites: string[] = [];
/** How many of the next note saves fail. */
let noteSaveFailures = 0;
let noteSaveGate: Promise<void> = Promise.resolve();
let noteCreateGate: Promise<void> = Promise.resolve();
let noteCreateFails = false;
const todoWrites: string[] = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://runtime.test');
  if (url.pathname.startsWith('/api/project-context/')) {
    const planId = url.pathname.match(/\/plans\/([^/]+)$/)?.[1];
    if (planId && !init?.method) {
      const plan = serverContext.plans.find((entry) => entry.id === planId);
      if (!plan) return Response.json({ error: 'not found' }, { status: 404 });
      return Response.json({ ...plan, raw: planRaw, body: planRaw, path: null });
    }
    const todoId = url.pathname.match(/\/todos\/([^/]+)$/)?.[1];
    if (todoId && init?.method === 'PATCH') {
      todoWrites.push(`${todoId} ${String(init.body)}`);
      const { completed } = z.object({ completed: z.boolean() }).parse(JSON.parse(String(init.body)));
      serverContext = { ...serverContext, todos: serverContext.todos.map(todo => todo.id === todoId ? { ...todo, completed } : todo) };
      return Response.json(serverContext);
    }
    if (url.pathname.endsWith('/notes') && init?.method === 'POST') {
      await noteCreateGate;
      if (noteCreateFails) return Response.json({ error: 'offline' }, { status: 503 });
      const { body } = z.object({ body: z.string() }).parse(JSON.parse(String(init.body)));
      const created = { ...peerNote, id: `note-${serverContext.notes.length + 1}`, body };
      serverContext = { ...serverContext, notes: [...serverContext.notes, created] };
      return Response.json({ note: created, context: serverContext });
    }
    if (init?.method === 'PATCH') {
      noteWrites.push(String(init.body));
      await noteSaveGate;
      if (noteSaveFailures > 0) {
        noteSaveFailures -= 1;
        return Response.json({ error: 'offline' }, { status: 503 });
      }
      const { body } = z.object({ body: z.string() }).parse(JSON.parse(String(init.body)));
      const saved = { ...peerNote, body: body.trim(), updatedAt: 2 };
      serverContext = { ...serverContext, notes: [saved] };
      return Response.json({ note: saved });
    }
    reads += 1;
    if (readFailed) return Response.json({ error: 'offline' }, { status: 503 });
    return readContext();
  }
  return Response.json({ error: 'Unavailable in this fixture' }, { status: 503 });
}, originalFetch);

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { SyncProvider } = await import('@/sync/sync-context');
const { OpenCode } = await import('@opencode/client');
const { resolveProjectContextId } = await import('@/lib/projectContextApi');
const { subscribeOpenchamberEvents } = await import('@/lib/openchamberEvents');
const { useProjectContextStore } = await import('@/stores/useProjectContextStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { ProjectNotesTodoPanel } = await import('./ProjectNotesTodoPanel');
const { EditorView } = await import('@codemirror/view');

const project = { id: 'chats', path: '/fixture/chats' };
const host = document.createElement('div');
document.body.append(host);
let root: ReturnType<typeof createRoot> | null = null;
let releaseStream = () => {};

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const announce = async (projectId = resolveProjectContextId(project)) => {
  await act(async () => {
    TestEventSource.instances[0].onmessage?.({
      data: JSON.stringify({ type: 'openchamber:project-context-changed', properties: { projectId } }),
    });
    await new Promise(resolve => setTimeout(resolve, 0));
  });
};
// An open note renders Markdown, which reads the runtime; nothing here may call it.
const unavailable = (): never => { throw new Error('The knowledge panel must not call runtime APIs'); };
const runtimeApis: RuntimeAPIs = {
  runtime: { platform: 'web', isDesktop: false, isVSCode: false },
  get terminal() { return unavailable(); },
  get git() { return unavailable(); },
  get files() { return unavailable(); },
  get settings() { return unavailable(); },
  get notifications() { return unavailable(); },
  get sourceControl() { return unavailable(); },
};
const sdk = OpenCode.make({
  baseUrl: 'http://runtime.test',
  fetch: async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }),
});
const render = async (visible = true, projectRef = project) => {
  await act(async () => root?.render(
    <RuntimeAPIContext.Provider value={runtimeApis}>
      <SyncProvider sdk={sdk} directory="">
        <I18nProvider><ThemeSystemProvider><ProjectNotesTodoPanel projectRef={projectRef} visible={visible} /></ThemeSystemProvider></I18nProvider>
      </SyncProvider>
    </RuntimeAPIContext.Provider>,
  ));
  await settle();
};
/** Opens the only note from the list and returns its editor. */
const openNoteEditor = async () => {
  const card = host.querySelector<HTMLElement>('li[role="button"]');
  if (!card) throw new Error('Note card missing');
  await act(async () => card.click());
  // The editor loads lazily.
  await settle();
  await settle();
  const editorNode = host.querySelector<HTMLElement>('.cm-editor');
  const view = editorNode ? EditorView.findFromDOM(editorNode) : null;
  if (!view) throw new Error('Note editor missing');
  return {
    type: (text: string) => act(async () => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    }),
    text: () => view.state.doc.toString(),
    blur: () => act(async () => {
      view.contentDOM.dispatchEvent(new Event('blur'));
    }),
  };
};
/** Holds the note autosave timer, so a test runs it instead of waiting for it. */
const holdAutosave = () => {
  const originalTimeout = browser.setTimeout.bind(browser);
  const originalClear = browser.clearTimeout.bind(browser);
  const scheduled: Array<{ save: () => void; handle: ReturnType<typeof originalTimeout>; cancelled: boolean }> = [];
  const timeout = spyOn(browser, 'setTimeout').mockImplementation((callback, delay, ...args) => {
    if (delay !== 400) return originalTimeout(callback, delay, ...args);
    const handle = originalTimeout(() => undefined, 0);
    originalClear(handle);
    scheduled.push({ save: () => callback(...args), handle, cancelled: false });
    return handle;
  });
  const clear = spyOn(browser, 'clearTimeout').mockImplementation((handle) => {
    const held = scheduled.find((timer) => timer.handle === handle);
    if (held) held.cancelled = true;
    originalClear(handle);
  });
  return {
    scheduled,
    run: () => act(async () => {
      const timer = scheduled.at(-1);
      if (!timer || timer.cancelled) throw new Error('Autosave was not scheduled');
      timer.save();
    }),
    restore: () => {
      timeout.mockRestore();
      clear.mockRestore();
    },
  };
};
const mount = async () => {
  root = createRoot(host);
  await render();
};

beforeEach(() => {
  TestEventSource.instances = [];
  serverContext = emptyContext();
  readFailed = false;
  readContext = async () => Response.json(serverContext);
  reads = 0;
  planRaw = '';
  noteWrites.length = 0;
  noteSaveFailures = 0;
  noteSaveGate = Promise.resolve();
  todoWrites.length = 0;
  noteCreateGate = Promise.resolve();
  noteCreateFails = false;
  Object.defineProperty(browser.document, 'visibilityState', { value: 'visible', configurable: true });
  Object.defineProperty(browser.navigator, 'onLine', { value: true, configurable: true });
  useProjectContextStore.getState().reset();
  useUIStore.setState({ projectContextTab: 'notes', isMobile: false });
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  // App already owns this shared connection before its knowledge panel opens.
  releaseStream = subscribeOpenchamberEvents(() => {});
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  releaseStream();
  useProjectContextStore.getState().reset();
});

afterAll(async () => {
  globalThis.fetch = originalFetch;
  await browser.happyDOM.close();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

test('adopts peer note creation, edits, and todo completion without remounting', async () => {
  await mount();
  expect(host.querySelectorAll('li')).toHaveLength(0);

  serverContext = { ...serverContext, notes: [peerNote] };
  await announce();
  expect(host.textContent).toContain('Peer note');

  serverContext = { ...serverContext, notes: [{ ...peerNote, body: 'Peer edited note', updatedAt: 2 }] };
  await announce();
  expect(host.textContent).toContain('Peer edited note');
  expect(host.querySelectorAll('li')).toHaveLength(1);

  // Opening a note swaps the list for the note; the back control returns.
  const card = host.querySelector<HTMLElement>('li[role="button"]');
  if (!card) throw new Error('Note card missing');
  await act(async () => card.click());
  expect(host.querySelector('li')).toBeNull();
  const back = host.querySelector<HTMLButtonElement>('button[aria-label="Back to notes"]');
  if (!back) throw new Error('Back control missing');
  await act(async () => back.click());
  expect(host.querySelectorAll('li')).toHaveLength(1);

  serverContext = { ...serverContext, todos: [{ id: 'peer-todo', text: 'Peer todo', completed: false, createdAt: 1 }] };
  await announce();
  const todoTab = Array.from(host.querySelectorAll<HTMLButtonElement>('nav button'))
    .find(button => button.textContent?.startsWith('Todo'));
  if (!todoTab) throw new Error('Todo tab missing');
  await act(async () => todoTab.click());
  expect(host.textContent).toContain('Peer todo');
  expect(host.querySelector('[role="checkbox"]')?.getAttribute('aria-checked')).toBe('false');

  serverContext = { ...serverContext, todos: [{ ...serverContext.todos[0], completed: true }] };
  await announce();
  expect(host.querySelector('[role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');
  expect(TestEventSource.instances).toHaveLength(1);
});

test('checking a todo sends that todo alone and keeps one an agent added meanwhile', async () => {
  serverContext = { ...serverContext, todos: [{ id: 'mine', text: 'Mine', completed: false, createdAt: 1 }] };
  await mount();
  const todoTab = Array.from(host.querySelectorAll<HTMLButtonElement>('nav button'))
    .find(button => button.textContent?.startsWith('Todo'));
  if (!todoTab) throw new Error('Todo tab missing');
  await act(async () => todoTab.click());
  // Added on the server with no announcement reaching the panel yet.
  serverContext = { ...serverContext, todos: [{ id: 'agent', text: 'From an agent', completed: false, createdAt: 2 }, ...serverContext.todos] };

  const checkbox = host.querySelector<HTMLElement>('[role="checkbox"]');
  if (!checkbox) throw new Error('Todo checkbox missing');
  await act(async () => checkbox.click());
  await settle();

  expect(todoWrites).toEqual(['mine {"completed":true}']);
  expect(host.textContent).toContain('From an agent');
  expect(host.textContent).toContain('Mine');
});

test('refreshing an edited note preserves its unsaved draft and ignores another owner', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  await mount();
  const editor = await openNoteEditor();
  await editor.type('Unsaved local draft');

  const initialReads = reads;
  serverContext = { ...serverContext, notes: [{ ...peerNote, body: 'Peer replacement', updatedAt: 2 }] };
  await announce(resolveProjectContextId({ id: 'other', path: '/fixture/other' }));
  expect(reads).toBe(initialReads);
  await announce();
  expect(useProjectContextStore.getState().getEntry(project).notes[0].body).toBe('Peer replacement');
  expect(editor.text()).toBe('Unsaved local draft');
});

test('peer refreshes do not postpone the local note autosave', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  await mount();
  const editor = await openNoteEditor();
  const autosave = holdAutosave();
  try {
    await editor.type('Local autosave draft');
    for (let index = 0; index < 8; index += 1) {
      if (index === 4) {
        await autosave.run();
        await settle();
      }
      serverContext = { ...serverContext, todos: [{ id: 'peer-todo', text: `Peer edit ${index}`, completed: false, createdAt: 1 }] };
      await announce();
    }
    expect(autosave.scheduled).toHaveLength(1);
  } finally {
    autosave.restore();
  }
  expect(noteWrites).toEqual([JSON.stringify({ body: 'Local autosave draft' })]);
});

test('note autosave keeps whitespace in the editor and accepts later peer changes', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  await mount();
  const editor = await openNoteEditor();
  const autosave = holdAutosave();
  try {
    await editor.type('  Local draft \n');
    expect(noteWrites).toEqual([]);
    await autosave.run();
  } finally {
    autosave.restore();
  }
  expect(noteWrites).toEqual([JSON.stringify({ body: 'Local draft' })]);
  expect(editor.text()).toBe('  Local draft \n');

  serverContext = { ...serverContext, notes: [{ ...peerNote, body: 'Peer replacement', updatedAt: 3 }] };
  await announce();
  expect(editor.text()).toBe('Peer replacement');
});

test('a failed note autosave keeps the typed text and saves it when the editor loses focus', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  await mount();
  const editor = await openNoteEditor();
  noteSaveFailures = 1;
  let release = () => {};
  noteSaveGate = new Promise((resolve) => { release = resolve; });
  const autosave = holdAutosave();
  try {
    await editor.type('Peer note and more');
    await autosave.run();
    await act(async () => release());
    await settle();
    expect(useProjectContextStore.getState().getEntry(project).notes[0].body).toBe('Peer note');
    expect(editor.text()).toBe('Peer note and more');
    expect(autosave.scheduled).toHaveLength(1);
    expect(noteWrites).toHaveLength(1);
  } finally {
    autosave.restore();
  }

  await editor.blur();
  await settle();
  expect(serverContext.notes[0].body).toBe('Peer note and more');
  expect(editor.text()).toBe('Peer note and more');
});

test('a failed early save does not mark a later save of the same text as unsaved', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  await mount();
  const editor = await openNoteEditor();
  noteSaveFailures = 1;
  let release = () => {};
  noteSaveGate = new Promise((resolve) => { release = resolve; });
  const autosave = holdAutosave();
  try {
    await editor.type('Peer note A');
    await autosave.run();
    await editor.type('Peer note B');
    await autosave.run();
    await editor.type('Peer note A');
    await autosave.run();
    await act(async () => release());
    await settle();
  } finally {
    autosave.restore();
  }
  expect(noteWrites).toHaveLength(3);
  expect(serverContext.notes[0].body).toBe('Peer note A');
  expect(editor.text()).toBe('Peer note A');

  await editor.blur();
  await settle();
  expect(noteWrites).toHaveLength(3);

  serverContext = { ...serverContext, notes: [{ ...peerNote, body: 'Peer replacement', updatedAt: 3 }] };
  await announce();
  expect(editor.text()).toBe('Peer replacement');
});

test('hidden panels stop refreshing and re-read when they become visible again', async () => {
  await mount();
  const initialReads = reads;
  await render(false);
  serverContext = { ...serverContext, notes: [peerNote] };
  await announce();
  await act(async () => browser.dispatchEvent(new browser.Event('focus')));
  expect(reads).toBe(initialReads);

  await render();
  expect(reads).toBe(initialReads + 1);
  expect(host.textContent).toContain('Peer note');
});

test('showing the plan list again refreshes its server progress before the periodic read', async () => {
  const plan = {
    id: 'plan-1', file: 'plan-1.md', title: 'List refresh', createdAt: 1, pinned: false,
    progress: { done: 1, total: 3 },
  };
  serverContext = { ...emptyContext(), plans: [plan] };
  await mount();
  await openTab('Plans');
  await settle();
  expect(host.textContent).toContain('1/3');
  await openTab('Notes');
  const readsBeforeReturn = reads;
  serverContext = { ...serverContext, plans: [{ ...plan, progress: { done: 2, total: 3 } }] };
  await openTab('Plans');
  await settle();
  expect(reads).toBe(readsBeforeReturn + 1);
  expect(host.textContent).toContain('2/3');
});

test('opening a plan from the list shows server progress changed since the list read', async () => {
  const plan = {
    id: 'plan-1', file: 'plan-1.md', title: 'List refresh', createdAt: 1, pinned: false,
    progress: { done: 1, total: 3 },
  };
  serverContext = { ...emptyContext(), plans: [plan] };
  planRaw = '# List refresh\n\n## Steps\n\n- [x] One\n- [ ] Two\n- [ ] Three';
  await mount();
  await openTab('Plans');
  await settle();
  expect(host.textContent).toContain('1/3');

  const readsBeforeOpen = reads;
  serverContext = { ...serverContext, plans: [{ ...plan, progress: { done: 2, total: 3 } }] };
  planRaw = '# List refresh\n\n## Steps\n\n- [x] One\n- [x] Two\n- [ ] Three\n\nUpdated body';
  const planButton = [...host.querySelectorAll<HTMLButtonElement>('li button')]
    .find((button) => button.textContent?.includes('List refresh'));
  if (!planButton) throw new Error('Plan row missing');
  await act(async () => planButton.click());
  for (let turn = 0; turn < 50 && !host.textContent?.includes('Updated body'); turn += 1) {
    await settle();
  }
  expect(host.querySelector('.typography-markdown-body')?.textContent).toContain('Updated body');
  expect(host.textContent).toContain('2/3');
  expect(reads).toBe(readsBeforeOpen + 1);
});

test('a hidden plan list reads once when it becomes visible', async () => {
  serverContext = {
    ...emptyContext(),
    plans: [{
      id: 'plan-1', file: 'plan-1.md', title: 'Hidden list', createdAt: 1, pinned: false,
      progress: { done: 1, total: 3 },
    }],
  };
  useUIStore.setState({ projectContextTab: 'plans' });
  root = createRoot(host);
  await render(false);
  expect(reads).toBe(0);

  await render(true);
  expect(reads).toBe(1);
  expect(host.textContent).toContain('1/3');
});

test('showing the plan list while hidden or offline does not read', async () => {
  serverContext = {
    ...emptyContext(),
    plans: [{
      id: 'plan-1', file: 'plan-1.md', title: 'Quiet list', createdAt: 1, pinned: false,
      progress: { done: 1, total: 3 },
    }],
  };
  await mount();
  const initialReads = reads;
  Object.defineProperty(browser.document, 'visibilityState', { value: 'hidden', configurable: true });
  await openTab('Plans');
  expect(reads).toBe(initialReads);

  Object.defineProperty(browser.document, 'visibilityState', { value: 'visible', configurable: true });
  Object.defineProperty(browser.navigator, 'onLine', { value: false, configurable: true });
  await openTab('Notes');
  await openTab('Plans');
  expect(reads).toBe(initialReads);
});

test('hidden and offline documents catch up on return without background reads', async () => {
  await mount();
  const initialReads = reads;
  Object.defineProperty(browser.document, 'visibilityState', { value: 'hidden', configurable: true });
  serverContext = { ...serverContext, notes: [peerNote] };
  await announce();
  expect(reads).toBe(initialReads);

  Object.defineProperty(browser.document, 'visibilityState', { value: 'visible', configurable: true });
  Object.defineProperty(browser.navigator, 'onLine', { value: false, configurable: true });
  await act(async () => browser.document.dispatchEvent(new browser.Event('visibilitychange')));
  expect(reads).toBe(initialReads);

  Object.defineProperty(browser.navigator, 'onLine', { value: true, configurable: true });
  await act(async () => {
    browser.dispatchEvent(new browser.Event('online'));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(reads).toBe(initialReads + 1);
  expect(host.textContent).toContain('Peer note');
});

test('failed refreshes keep the last good snapshot and a reconnect recovers missed changes', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  await mount();
  readFailed = true;
  await announce();
  expect(host.textContent).toContain('Peer note');
  expect(useProjectContextStore.getState().getEntry(project).error).toBe('offline');

  readFailed = false;
  serverContext = { ...serverContext, notes: [{ ...peerNote, body: 'Changed while disconnected' }] };
  await act(async () => {
    TestEventSource.instances[0].onmessage?.({ data: JSON.stringify({ type: 'openchamber:event-stream-ready', properties: {} }) });
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(host.textContent).toContain('Changed while disconnected');
  expect(useProjectContextStore.getState().getEntry(project).error).toBeNull();
  expect(TestEventSource.instances).toHaveLength(1);
});

test('bursts share one read and changes during that read earn only one trailing refresh', async () => {
  await mount();
  const initialReads = reads;
  let releaseRead: (response: Response) => void = () => { throw new Error('No pending read'); };
  const pending = new Promise<Response>(resolve => { releaseRead = resolve; });
  readContext = () => pending;
  const event = { data: JSON.stringify({ type: 'openchamber:project-context-changed', properties: { projectId: resolveProjectContextId(project) } }) };
  await act(async () => {
    for (let index = 0; index < 20; index += 1) TestEventSource.instances[0].onmessage?.(event);
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(reads).toBe(initialReads + 1);

  serverContext = { ...serverContext, notes: [peerNote] };
  readContext = async () => Response.json(serverContext);
  await act(async () => {
    for (let index = 0; index < 20; index += 1) TestEventSource.instances[0].onmessage?.(event);
    releaseRead(Response.json(emptyContext()));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(reads).toBe(initialReads + 2);
  expect(host.textContent).toContain('Peer note');
});

test('search opens from its button, filters the list, and closing it clears the filter', async () => {
  serverContext = { ...serverContext, notes: [peerNote, { ...peerNote, id: 'other-note', body: 'Release checklist' }] };
  await mount();
  expect(host.querySelectorAll('li')).toHaveLength(2);

  const searchButton = host.querySelector<HTMLButtonElement>('button[aria-label="Search chats"]');
  if (!searchButton) throw new Error('Search button missing');
  await act(async () => searchButton.click());
  expect(searchButton.getAttribute('aria-pressed')).toBe('true');

  const input = Array.from(browser.document.querySelectorAll('input'))
    .find(element => element.getAttribute('aria-label') === 'Search chats');
  const setter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  if (!input || !setter) throw new Error('Search field missing');
  await act(async () => {
    setter.call(input, 'Release');
    input.dispatchEvent(new browser.Event('input', { bubbles: true }));
  });
  expect(host.querySelectorAll('li')).toHaveLength(1);

  const close = host.querySelector<HTMLButtonElement>('button[aria-label="Close search"]');
  if (!close) throw new Error('Close control missing');
  await act(async () => close.click());
  expect(host.querySelector('[role="search"]')).toBeNull();
  expect(host.querySelectorAll('li')).toHaveLength(2);
});

test('going back from an open note returns to where the list was', async () => {
  serverContext = { ...serverContext, notes: [peerNote, { ...peerNote, id: 'second-note', body: 'Second note' }] };
  await mount();
  const scroller = host.querySelector<HTMLElement>('ul')?.closest<HTMLElement>('.overflow-y-auto');
  if (!scroller) throw new Error('List scroller missing');
  scroller.scrollTop = 120;

  const card = host.querySelector<HTMLElement>('li[data-knowledge-entry-id="second-note"]');
  if (!card) throw new Error('Note card missing');
  await act(async () => card.click());
  // A browser drops the offset while the short note view fills the scroller.
  scroller.scrollTop = 0;
  const back = host.querySelector<HTMLButtonElement>('button[aria-label="Back to notes"]');
  if (!back) throw new Error('Back control missing');
  await act(async () => back.click());

  expect(scroller.scrollTop).toBe(120);
  expect(browser.document.activeElement?.getAttribute('data-knowledge-entry-id')).toBe('second-note');
});

/** The add field of the open section. */
const field = () => {
  const element = host.querySelector<HTMLTextAreaElement>('textarea');
  if (!element) throw new Error('Add field missing');
  return element;
};
const type = (text: string) => act(async () => {
  const element = browser.document.querySelector('textarea');
  const setter = Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set;
  if (!element || !setter) throw new Error('Add field missing');
  setter.call(element, text);
  element.dispatchEvent(new browser.Event('input', { bubbles: true }));
});
const openTab = async (label: string) => {
  const tab = Array.from(host.querySelectorAll<HTMLButtonElement>('nav button'))
    .find(button => button.textContent?.startsWith(label));
  if (!tab) throw new Error(`${label} tab missing`);
  await act(async () => tab.click());
};

test('a new note keeps its unsaved text per project through a tab switch and a remount, until it is added', async () => {
  await mount();
  await type('Half-written note');
  await openTab('Todo');
  await type('Half-written todo');
  await openTab('Notes');
  expect(field().value).toBe('Half-written note');

  // Another project has its own, empty field; the first keeps its text.
  const other = { id: 'other', path: '/fixture/other' };
  await render(true, other);
  expect(field().value).toBe('');
  await render();
  expect(field().value).toBe('Half-written note');

  // A remount stands for a reload: the text comes back from storage.
  await act(async () => root?.unmount());
  root = createRoot(host);
  await render();
  expect(field().value).toBe('Half-written note');
  await openTab('Todo');
  expect(field().value).toBe('Half-written todo');
  await openTab('Notes');

  const send = host.querySelector<HTMLButtonElement>('button[aria-label="Add note"]');
  if (!send) throw new Error('Send button missing');
  await act(async () => send.click());
  await settle();
  expect(serverContext.notes.map(note => note.body)).toEqual(['Half-written note']);
  expect(field().value).toBe('');

  await act(async () => root?.unmount());
  root = createRoot(host);
  await render();
  expect(field().value).toBe('');
});

test('a failed add puts the text back into its own project, not the one open meanwhile', async () => {
  await mount();
  await type('Note for this project');
  let release = () => {};
  noteCreateGate = new Promise((resolve) => { release = resolve; });
  noteCreateFails = true;
  const send = host.querySelector<HTMLButtonElement>('button[aria-label="Add note"]');
  if (!send) throw new Error('Send button missing');
  await act(async () => send.click());
  expect(field().value).toBe('');

  await render(true, { id: 'other', path: '/fixture/other' });
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 0)); });
  await settle();
  expect(field().value).toBe('');

  await render();
  expect(field().value).toBe('Note for this project');
});

// The phone's pinned row asks the panel to open one note.
const { toast } = await import('@/components/ui');
const secondNote: ProjectNote = { id: 'second-note', body: 'Second note', source: 'manual', pinned: false, createdAt: 2, updatedAt: 2 };
const askForNote = async (noteId: string, projectContextId = resolveProjectContextId(project) ?? '') => {
  await act(async () => useUIStore.getState().requestProjectKnowledgeNote(projectContextId, noteId));
  await settle();
};
const noteRequest = () => useUIStore.getState().projectKnowledgeNoteRequest;
const openEditorText = async () => {
  await settle();
  await settle();
  const editorNode = host.querySelector<HTMLElement>('.cm-editor');
  const view = editorNode ? EditorView.findFromDOM(editorNode) : null;
  return view ? view.state.doc.toString() : null;
};

test('a requested note opens once a panel that was still loading holds it', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  readContext = async () => { await gate; return Response.json(serverContext); };
  await mount();

  await askForNote(peerNote.id);
  expect(await openEditorText()).toBeNull();
  expect(noteRequest()).not.toBeNull();

  await act(async () => release());
  await settle();
  expect(await openEditorText()).toBe('Peer note');
  expect(noteRequest()).toBeNull();
});

test('a requested note waits for a hidden panel and opens when it is shown, on the Notes section', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  root = createRoot(host);
  await render(false);
  useUIStore.setState({ projectContextTab: 'todos' });

  await askForNote(peerNote.id);
  expect(await openEditorText()).toBeNull();
  expect(noteRequest()).not.toBeNull();

  await render(true);
  expect(await openEditorText()).toBe('Peer note');
  expect(useUIStore.getState().projectContextTab).toBe('notes');
});

test('a requested note the project no longer has is reported as gone, and a failed read as failed', async () => {
  const reported = spyOn(toast, 'error').mockImplementation(() => '');
  try {
    serverContext = { ...serverContext, notes: [peerNote] };
    await mount();

    await askForNote('deleted-note');
    await settle();
    expect(reported.mock.calls.map((call) => call[0])).toEqual(['This note no longer exists']);
    expect(noteRequest()).toBeNull();
    expect(await openEditorText()).toBeNull();

    // The same request while the server cannot be read says nothing about the note.
    readFailed = true;
    await askForNote('another-note');
    await settle();
    expect(reported.mock.calls.map((call) => call[0])).toEqual(['This note no longer exists', 'Failed to load project notes']);
    expect(noteRequest()).toBeNull();
  } finally {
    reported.mockRestore();
  }
});

test('a requested note replaces an open search and another open note without losing what was typed there', async () => {
  serverContext = { ...serverContext, notes: [peerNote, secondNote] };
  await mount();
  const firstCard = [...host.querySelectorAll<HTMLElement>('li[role="button"]')].find((card) => card.textContent?.includes('Peer note'));
  if (!firstCard) throw new Error('Note card missing');
  await act(async () => firstCard.click());
  await settle();
  await settle();
  const editorNode = host.querySelector<HTMLElement>('.cm-editor');
  const view = editorNode ? EditorView.findFromDOM(editorNode) : null;
  if (!view) throw new Error('Note editor missing');
  await act(async () => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'Typed and not saved yet' } }); });
  const searchToggle = () => host.querySelector<HTMLButtonElement>('button[aria-pressed][aria-label^="Search"]');
  await act(async () => searchToggle()?.click());
  expect(searchToggle()?.getAttribute('aria-pressed')).toBe('true');

  await askForNote(secondNote.id);

  expect(await openEditorText()).toBe('Second note');
  expect(noteWrites.map((write) => JSON.parse(write).body)).toContain('Typed and not saved yet');
  expect(searchToggle()?.getAttribute('aria-pressed')).toBe('false');
});

test('a note requested for another project or another host is dropped', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  await mount();

  await askForNote(peerNote.id, 'path_another_project');
  expect(noteRequest()).toBeNull();
  expect(await openEditorText()).toBeNull();

  await act(async () => {
    useUIStore.setState({ projectKnowledgeNoteRequest: { projectContextId: resolveProjectContextId(project) ?? '', noteId: peerNote.id, runtimeKey: 'another-host' } });
  });
  await settle();
  expect(noteRequest()).toBeNull();
  expect(await openEditorText()).toBeNull();
});

test('a requested note still being read for is dropped when the panel is closed, and does not open on the next visit', async () => {
  serverContext = { ...serverContext, notes: [peerNote] };
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  readContext = async () => { await gate; return Response.json(serverContext); };
  await mount();
  await askForNote(peerNote.id);
  expect(noteRequest()).not.toBeNull();

  await render(false);
  expect(noteRequest()).toBeNull();

  await act(async () => release());
  await settle();
  await render(true);
  expect(await openEditorText()).toBeNull();
});
