import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { EditorView } from '@codemirror/view';
import { z } from 'zod';

type PlanFixture = {
  host: HTMLElement;
  wait: (ms: number) => Promise<void>;
  stored: { raw: string; progress?: { done: number; total: number }; failContext: boolean };
  writes: string[];
  requests: string[];
  releaseContext: (fail?: boolean) => void;
};

const withPlanView = async (run: (fixture: PlanFixture) => Promise<void>, options: {
  raw?: string;
  viewMode?: 'edit' | 'preview';
  progress?: { done: number; total: number };
  cachedProgress?: { done: number; total: number };
  holdContext?: boolean;
} = {}) => {
  const dom = new Window({ url: 'http://runtime.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    Document: dom.Document, Text: dom.Text, Range: dom.Range,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent, InputEvent: dom.InputEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const previousFetch = globalThis.fetch;
  const stored: PlanFixture['stored'] = { raw: options.raw ?? '# Plan A\n\nOriginal', progress: options.progress, failContext: false };
  if (options.viewMode) dom.localStorage.setItem('openchamber:plan:md-viewer-mode', JSON.stringify(options.viewMode));
  const planBase = () => ({
    id: 'A', file: 'A.md', title: 'Plan A', createdAt: 1, pinned: false,
  });
  const planLink = () => ({ ...planBase(), progress: stored.progress });
  const writes: string[] = [];
  const requests: string[] = [];
  let contextGate: Promise<boolean> | null = null;
  let releaseContext: (fail?: boolean) => void = () => {};
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://runtime.test');
    requests.push(`${url.pathname}${url.search}`);
    if (url.pathname === '/api/fs/home') return Response.json({ home: '/fixture' });
    if (url.pathname === '/api/config/settings') return Response.json({});
    if (url.pathname === '/api/magic-prompts') return Response.json({ version: 1, overrides: {} });
    if (url.pathname.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'Content-Type': 'text/event-stream' } });
    if (url.pathname.endsWith('/plans/A')) {
      if (init?.method === 'PUT') {
        const { raw } = z.object({ raw: z.string() }).parse(JSON.parse(String(init.body)));
        writes.push(raw);
        stored.raw = raw;
        return Response.json({ plan: planLink(), raw });
      }
      return Response.json({ ...planBase(), raw: stored.raw, body: stored.raw, path: null });
    }
    if (url.pathname.startsWith('/api/project-context/')) {
      const gate = contextGate;
      if (gate) {
        contextGate = null;
        if (await gate) return Response.json({ error: 'offline' }, { status: 503 });
      }
      if (stored.failContext) return Response.json({ error: 'offline' }, { status: 503 });
      return Response.json({ notes: [], todos: [], plans: [planLink()], sharedPlansDir: null });
    }
    return Response.json({ error: 'Unavailable in fixture' }, { status: 503 });
  }, previousFetch);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../web/src/api/index');
  const { SyncProvider } = await import('@/sync/sync-context');
  const { opencodeClient } = await import('@/lib/opencode/client');
  const { useProjectContextStore } = await import('@/stores/useProjectContextStore');
  const { PlanView } = await import('./PlanView');
  const projectRef = { id: 'plan-fixture', path: '/plan-fixture' };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const apis = createWebAPIs();
  const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
  try {
    useProjectContextStore.getState().reset();
    if (options.cachedProgress) {
      const progress = stored.progress;
      stored.progress = options.cachedProgress;
      await act(async () => { await useProjectContextStore.getState().load(projectRef, { force: true }); });
      stored.progress = progress;
    }
    if (options.holdContext) {
      contextGate = new Promise<boolean>((resolve) => { releaseContext = (fail) => resolve(fail === true); });
    }
    await act(async () => root.render(<I18nProvider><ThemeSystemProvider><RuntimeAPIContext.Provider value={apis}>
      <SyncProvider sdk={opencodeClient.getSdkClient()} directory="/plan-fixture">
        <PlanView savedProjectPlan={{ projectRef, planId: 'A' }} />
      </SyncProvider>
    </RuntimeAPIContext.Provider></ThemeSystemProvider></I18nProvider>));
    await wait(30);
    await run({ host, wait, stored, writes, requests, releaseContext });
  } finally {
    await act(async () => root.unmount());
    useProjectContextStore.getState().reset();
    globalThis.fetch = previousFetch;
    dom.happyDOM.cancelAsync();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
};

test('an open plan takes agent saves and file edits while clean and keeps unsaved typing over them', async () => {
  await withPlanView(async ({ host, wait, stored, writes }) => {
    const editor = () => {
      const element = host.querySelector('.cm-editor');
      if (!(element instanceof HTMLElement)) throw new Error(`Editor missing: ${host.textContent}`);
      const view = EditorView.findFromDOM(element);
      if (!view) throw new Error('Editor view missing');
      return view;
    };
    // The observer refreshes on focus as it does on a change announcement.
    const agentWrites = async (raw: string) => {
      stored.raw = raw;
      await act(async () => { window.dispatchEvent(new Event('focus')); });
      await wait(30);
    };
    expect(editor().state.doc.toString()).toBe('# Plan A\n\nOriginal');

    await agentWrites('# Plan A\n\nAgent edit');
    expect(editor().state.doc.toString()).toBe('# Plan A\n\nAgent edit');
    // A file edit sends no announcement; the open plan finds it by checking.
    stored.raw = '# Plan A\n\n- [x] Agent edit';
    await wait(2200);
    expect(editor().state.doc.toString()).toBe('# Plan A\n\n- [x] Agent edit');
    await agentWrites('# Plan A\n\nAgent edit');
    // Opening and adopting are reads; neither writes the text back.
    await wait(450);
    expect(writes).toEqual([]);

    await act(async () => editor().dispatch({ changes: { from: editor().state.doc.length, insert: '\nMine' } }));
    await agentWrites('# Plan A\n\nSecond agent edit');
    expect(editor().state.doc.toString()).toBe('# Plan A\n\nAgent edit\nMine');
    await wait(450);
    expect(writes).toEqual(['# Plan A\n\nAgent edit\nMine']);
    expect(stored.raw).toBe('# Plan A\n\nAgent edit\nMine');
  }, { viewMode: 'edit' });
});

test('an external plan edit refreshes server progress for the header and keeps it when the read fails', async () => {
  const { useProjectContextStore } = await import('@/stores/useProjectContextStore');
  const projectRef = { id: 'plan-fixture', path: '/plan-fixture' };
  await withPlanView(async ({ host, stored, wait, requests, writes }) => {
    const contextReads = () => requests.filter((path) => /^\/api\/project-context\/[^/]+$/.test(path)).length;
    expect(host.textContent).toContain('1/3');
    expect(contextReads()).toBe(1);

    stored.raw = '# Plan A\n\n## Steps\n\n- [x] One\n- [x] Two\n- [ ] Three';
    stored.progress = { done: 2, total: 3 };
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    for (let turn = 0; turn < 20 && !host.textContent?.includes('2/3'); turn += 1) await wait(10);
    expect(host.textContent).toContain('2/3');
    expect(contextReads()).toBe(2);

    stored.failContext = true;
    stored.raw = '# Plan A\n\n## Steps\n\n- [x] One\n- [x] Two\n- [x] Three\n\nFresh body after failed refresh';
    stored.progress = { done: 3, total: 3 };
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    for (let turn = 0; turn < 20 && (
      !host.querySelector('.typography-markdown-body')?.textContent?.includes('Fresh body after failed refresh')
      || useProjectContextStore.getState().getEntry(projectRef).error !== 'offline'
    ); turn += 1) {
      await wait(10);
    }
    const bodyAfterFailure = host.querySelector('.typography-markdown-body')?.textContent;
    expect(bodyAfterFailure).toContain('Fresh body after failed refresh');
    expect(contextReads()).toBe(3);
    expect(useProjectContextStore.getState().getEntry(projectRef).error).toBe('offline');
    expect(host.textContent).toContain('2/3');

    stored.failContext = false;
    await act(async () => { window.dispatchEvent(new Event('online')); });
    for (let turn = 0; turn < 20 && !host.querySelector('[title="Done"]'); turn += 1) await wait(10);
    expect(host.querySelector('.typography-markdown-body')?.textContent).toBe(bodyAfterFailure);
    expect(host.querySelector('[title="Done"]')).not.toBeNull();
    expect(useProjectContextStore.getState().getEntry(projectRef).error).toBeNull();
    expect(contextReads()).toBe(4);
    expect(writes).toEqual([]);
  }, {
    raw: '# Plan A\n\n## Steps\n\n- [x] One\n- [ ] Two\n- [ ] Three',
    progress: { done: 1, total: 3 },
  });
});

test('an open plan shows current server progress on first display over a stale cached list', async () => {
  await withPlanView(async ({ host, requests }) => {
    expect(host.querySelector('.typography-markdown-body')?.textContent).toContain('Fresh on disk');
    expect(host.textContent).toContain('2/3');
    const contextReads = requests.filter((path) => /^\/api\/project-context\/[^/]+$/.test(path)).length;
    expect(contextReads).toBe(2);
  }, {
    raw: '# Plan A\n\n## Steps\n\n- [x] One\n- [x] Two\n- [ ] Three\n\nFresh on disk',
    progress: { done: 2, total: 3 },
    cachedProgress: { done: 1, total: 3 },
  });
});

test('a standalone open plan refreshes progress when connectivity returns during its first context read', async () => {
  const { useProjectContextStore } = await import('@/stores/useProjectContextStore');
  const projectRef = { id: 'plan-fixture', path: '/plan-fixture' };
  await withPlanView(async ({ host, wait, requests, releaseContext }) => {
    const contextReads = () => requests.filter((path) => /^\/api\/project-context\/[^/]+$/.test(path)).length;
    const planReads = () => requests.filter((path) => path.endsWith('/plans/A')).length;
    for (let turn = 0; turn < 20 && (
      !host.querySelector('.typography-markdown-body')?.textContent?.includes('Fresh on disk')
      || planReads() < 2
      || contextReads() < 2
      || !useProjectContextStore.getState().getEntry(projectRef).loading
    ); turn += 1) {
      await wait(10);
    }
    expect(host.querySelector('.typography-markdown-body')?.textContent).toContain('Fresh on disk');
    expect(planReads()).toBe(2);
    expect(host.textContent).toContain('1/3');
    expect(useProjectContextStore.getState().getEntry(projectRef).loading).toBe(true);
    const readsWhileHeld = contextReads();

    await act(async () => { window.dispatchEvent(new Event('online')); });
    for (let turn = 0; turn < 20 && planReads() < 3; turn += 1) await wait(10);
    expect(planReads()).toBe(3);

    await act(async () => { releaseContext(true); });
    for (let turn = 0; turn < 20 && (
      contextReads() < readsWhileHeld + 1
      || useProjectContextStore.getState().getEntry(projectRef).loading
      || useProjectContextStore.getState().getEntry(projectRef).error
    ); turn += 1) {
      await wait(10);
    }

    expect(host.textContent).toContain('2/3');
    expect(useProjectContextStore.getState().getEntry(projectRef).error).toBeNull();
    expect(contextReads()).toBe(readsWhileHeld + 1);
  }, {
    raw: '# Plan A\n\n## Steps\n\n- [x] One\n- [x] Two\n- [ ] Three\n\nFresh on disk',
    progress: { done: 2, total: 3 },
    cachedProgress: { done: 1, total: 3 },
    holdContext: true,
  });
});

test('a press outside keeps an emptied edit of a saved plan comment', async () => {
  const { useInputStore } = await import('@/sync/input-store');
  const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
  useInputStore.setState({ composerAddress: { inline: { directory: '/plan-fixture', sessionKey: 'ses_plan' }, attachments: null } });
  try {
    await withPlanView(async ({ host, wait }) => {
      const lineNumber = [...host.querySelectorAll('.cm-lineNumbers .cm-gutterElement')].find((element) => element.textContent === '3');
      if (!lineNumber) throw new Error('Missing line number');
      await act(async () => {
        lineNumber.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      });
      await wait(30);
      const type = (text: string) => act(async () => {
        const field = host.querySelector<HTMLTextAreaElement>('[data-comment-input] textarea');
        if (!field) throw new Error(`Missing comment field: ${host.textContent}`);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const press = async (label: string) => {
        const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
        if (!button) throw new Error(`Missing ${label}`);
        await act(async () => { button.click(); });
        await wait(30);
      };
      await type('old words');
      await press('Attach');
      await press('Edit comment');
      await type('');
      await wait(120);
      await act(async () => { document.body.click(); });
      await wait(30);
      expect(host.querySelector<HTMLTextAreaElement>('[data-comment-input] textarea')?.value).toBe('');
    }, { viewMode: 'edit' });
  } finally {
    useInlineCommentDraftStore.setState({ drafts: {} });
    useInputStore.setState({ composerAddress: null });
  }
});

test('a plan opens to read without repeating its title, and an empty one opens to be written', async () => {
  await withPlanView(async ({ host }) => {
    expect(host.querySelector('.cm-editor')).toBeNull();
    const preview = host.querySelector('.typography-markdown-body');
    expect(preview?.textContent).toContain('Original');
    expect(preview?.querySelector('h1')).toBeNull();
  });
  await withPlanView(async ({ host }) => {
    expect(host.querySelector('.cm-editor')).not.toBeNull();
  }, { raw: '# Plan A\n' });
});

test('Run on several models opens the multi-run composer on the plan, in the plan\'s project, with separate worktrees', async () => {
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const previousProjects = useProjectsStore.getState();
  // Another project is active: the run still starts in the plan's own project.
  useProjectsStore.setState({
    projects: [
      { id: 'other', path: '/other', label: 'Other', addedAt: 1 },
      { id: 'plan-fixture', path: '/plan-fixture', label: 'Plan fixture', addedAt: 2 },
    ],
    activeProjectId: 'other',
  });
  try {
    await withPlanView(async ({ host, wait }) => {
      const implement = [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === 'Implement');
      if (!implement) throw new Error('Missing Implement');
      await act(async () => { implement.click(); });
      await wait(30);
      const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent === 'Run on several models');
      if (!item) throw new Error('Missing Run on several models');
      await act(async () => { item.click(); });
      await wait(50);

      const request = useUIStore.getState().parallelComposerRequest;
      expect(request?.isolate).toBe(true);
      expect(request?.plan).toEqual({ projectRef: { id: 'plan-fixture', path: '/plan-fixture' }, planId: 'A' });
      // The lanes get the Implement instructions and, with no plan file, the plan itself.
      expect(request?.prompt.startsWith('Implement this plan: Plan A\n\n')).toBe(true);
      expect(request?.prompt).toContain('The plan is already agreed; implement it end-to-end');
      expect(request?.prompt.endsWith('# Plan A\n\nOriginal')).toBe(true);
      const draft = useSessionUIStore.getState().newSessionDraft;
      expect(draft.open).toBe(true);
      expect(draft.selectedProjectId).toBe('plan-fixture');
    });
  } finally {
    useUIStore.setState({ parallelComposerRequest: null });
    useSessionUIStore.getState().closeNewSessionDraft();
    useProjectsStore.setState({ projects: previousProjects.projects, activeProjectId: previousProjects.activeProjectId });
  }
});

test('a phone, where runs are not launched, gets no Run on several models', async () => {
  const { useUIStore } = await import('@/stores/useUIStore');
  useUIStore.setState({ isMobile: true });
  try {
    await withPlanView(async ({ host, wait }) => {
      const implement = [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === 'Implement');
      if (!implement) throw new Error('Missing Implement');
      await act(async () => { implement.click(); });
      await wait(30);
      const labels = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((entry) => entry.textContent);
      expect(labels).toEqual(['Send to new session', 'Send to new worktree session']);
    });
  } finally {
    useUIStore.setState({ isMobile: false });
  }
});

test('only the Implement send dialog offers Run as goal', async () => {
  await withPlanView(async ({ host, wait }) => {
    const click = async (element: HTMLElement | null | undefined, name: string) => {
      if (!element) throw new Error(`Missing ${name}`);
      await act(async () => { element.click(); });
      await wait(30);
    };
    const menuItem = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent?.trim() === label);
    const openSendDialog = async (actionLabel: 'Improve' | 'Implement') => {
      if (actionLabel === 'Implement') {
        // A worded button: what a plan is for.
        await click([...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === 'Implement'), 'Implement');
      } else {
        // Improve lives in More actions, as a submenu.
        await click(host.querySelector<HTMLButtonElement>('button[aria-label="More actions"]'), 'More actions');
        await click(menuItem('Improve'), 'Improve');
      }
      const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent === 'Send to new session');
      if (!item) throw new Error(`Missing send item under ${actionLabel}`);
      await act(async () => { item.click(); });
      await wait(30);
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) throw new Error(`Missing send dialog for ${actionLabel}`);
      return dialog;
    };
    const closeDialog = async () => {
      await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
      await wait(30);
    };

    expect((await openSendDialog('Improve')).textContent).not.toContain('Run as goal');
    await closeDialog();
    expect((await openSendDialog('Implement')).textContent).toContain('Run as goal');
  });
});
