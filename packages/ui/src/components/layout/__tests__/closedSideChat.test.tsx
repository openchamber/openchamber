import { expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';

const directory = '/repo';
const SIDE = 'ses_side';
const MAIN = 'ses_main';

const withSideChat = async (run: (chat: {
  side: () => HTMLElement | null;
  text: (column: 'side' | 'main') => string | undefined;
  type: (column: 'side' | 'main', value: string) => Promise<void>;
  toggle: () => Promise<void>;
  close: () => void;
  settle: () => Promise<void>;
}) => Promise<void>, opened = true) => {
  const dom = installDom(() => new Promise<Response>(() => {}));
  const { EditorView } = await import('@codemirror/view');
  const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
  const { ChatContainer } = await import('@/components/chat/ChatContainer');
  const { TooltipProvider } = await import('@/components/ui/tooltip');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../browser/src/api');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { getSyncChildStores } = await import('@/sync/sync-refs');
  const { ContextPanel } = await import('../ContextPanel');
  const { ContextSurfacePanes } = await import('../ContextSurfacePanes');
  const projectsBefore = useProjectsStore.getState();
  const directoryBefore = useDirectoryStore.getState();
  const sessionBefore = useSessionUIStore.getState();
  const { contextPanelByDirectory, contextSurfaceZones, layoutAnimations } = useUIStore.getState();
  const runtime = createWebAPIs();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const settle = async () => {
    for (let round = 0; round < 40; round += 1) await act(async () => { await Promise.resolve(); });
    await act(async () => { jest.advanceTimersByTime(60); });
    await act(async () => { await Promise.resolve(); });
  };
  const side = () => [...host.querySelectorAll<HTMLElement>('section[aria-label]')]
    .find((section) => section.getAttribute('aria-label')?.includes(SIDE)) ?? null;
  const editor = (column: 'side' | 'main') => {
    const scope = column === 'side' ? side() : host.querySelector<HTMLElement>('[data-main]');
    const content = scope?.querySelector<HTMLElement>('.cm-content');
    return content ? EditorView.findFromDOM(content) : null;
  };
  const session = (id: string) => ({
    id, directory, projectID: 'repo', title: id, time: { created: 1, updated: 1 },
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  });
  const close = () => useUIStore.getState().closeContextZone(directory, 'right');
  jest.useFakeTimers();
  try {
    localStorage.clear();
    useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
    useDirectoryStore.setState({ currentDirectory: directory });
    useSessionUIStore.setState({ currentSessionId: MAIN, currentSessionDirectory: directory });
    useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: { chat: 'right' }, layoutAnimations: false });
    await act(async () => root.render(
      <ParityProviders sessionId={MAIN} directory={directory}>
        <RuntimeAPIContext.Provider value={runtime}>
          <TooltipProvider>
            <div data-main=""><ChatContainer active autoOpenDraft={false} /></div>
            <ContextPanel zone="right" />
            <ContextSurfacePanes />
          </TooltipProvider>
        </RuntimeAPIContext.Provider>
      </ParityProviders>,
    ));
    await act(async () => getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({
      session: [session(SIDE), session(MAIN)], message: { [SIDE]: [], [MAIN]: [] },
    }));
    await act(async () => {
      useUIStore.getState().openContextPanelTab(directory, {
        mode: 'chat', dedupeKey: `session:${SIDE}`, targetDirectory: directory,
      });
      if (!opened) close();
    });
    await settle();
    await run({
      side,
      text: (column) => editor(column)?.state.doc.toString(),
      type: async (column, value) => {
        const view = editor(column);
        if (!view) throw new Error(`no ${column} composer`);
        await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } }));
      },
      toggle: async () => {
        await act(async () => useUIStore.getState().openContextSurface(directory, 'chat'));
        await settle();
      },
      close,
      settle,
    });
  } finally {
    jest.useRealTimers();
    await act(async () => root.unmount());
    host.remove();
    useProjectsStore.setState(projectsBefore);
    useDirectoryStore.setState(directoryBefore);
    useSessionUIStore.setState(sessionBefore);
    useUIStore.setState({ contextPanelByDirectory, contextSurfaceZones, layoutAnimations });
    await dom.restore();
  }
};

test('a closed side chat keeps its transcript but nothing that takes keys, focus or inserted text', () => withSideChat(async ({ side, text, type, toggle, close, settle }) => {
  const { useInputStore } = await import('@/sync/input-store');
  const { isSessionCacheViewed, setExternallyViewedSession } = await import('@/sync/viewed-sessions');
  expect(text('side')).toBe('');
  await type('side', 'half a thought');
  side()?.querySelector<HTMLElement>('.cm-content')?.focus();
  setExternallyViewedSession(directory, SIDE, true);

  await act(async () => close());
  await settle();
  expect(side()).not.toBeNull();
  expect(side()?.querySelectorAll('.cm-content, textarea, input, [contenteditable="true"]').length).toBe(0);
  expect(side()?.contains(document.activeElement)).toBe(false);
  expect(isSessionCacheViewed(directory, SIDE)).toBe(false);

  await act(async () => useInputStore.getState().setPendingInputText('for the side chat', 'append', SIDE));
  await act(async () => window.dispatchEvent(new Event('focus')));
  await settle();
  expect(useInputStore.getState().pendingInputText).toBe('for the side chat');
  expect(side()?.contains(document.activeElement)).toBe(false);
  expect(isSessionCacheViewed(directory, SIDE)).toBe(false);
  expect(text('main')).toBe('');
  await act(async () => useInputStore.getState().setPendingInputText(null));

  await toggle();
  expect(text('side')).toBe('half a thought');
}), 60_000);

test('a side chat draft moves to the main chat and back when its session is opened there', () => withSideChat(async ({ side, text, type, toggle, close, settle }) => {
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  // A busy main column shows the new session up to 300 ms after the switch.
  const switched = async () => {
    await act(async () => { jest.advanceTimersByTime(600); });
    await settle();
  };
  await type('side', 'written beside');
  await act(async () => {
    close();
    useSessionUIStore.getState().setCurrentSession(SIDE, directory);
  });
  await switched();
  expect(side()).toBeNull();
  expect(text('main')).toBe('written beside');

  await type('main', 'finished in main');
  await act(async () => useSessionUIStore.getState().setCurrentSession(MAIN, directory));
  await switched();
  expect(text('main')).toBe('');
  await toggle();
  expect(text('side')).toBe('finished in main');

  await act(async () => close());
  await settle();
  await act(async () => useSessionUIStore.getState().setCurrentSession(SIDE, directory));
  await switched();
  await type('main', 'changed again');
  await act(async () => useSessionUIStore.getState().setCurrentSession(MAIN, directory));
  await switched();
  await toggle();
  expect(text('side')).toBe('changed again');
}), 60_000);

test('a closed side chat goes once a reply it has not shown ends, and stays gone when that reply is read elsewhere', () => withSideChat(async ({ side, toggle, close, settle }) => {
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const answered = (idle: number, viewed: number) => act(async () => useGlobalSessionsStore.getState().upsertSession({
    id: SIDE, directory, projectID: 'repo', title: SIDE, time: { created: 1, updated: idle, idle, viewed },
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }));
  await answered(10, 10);
  await act(async () => close());
  await settle();
  expect(side()).not.toBeNull();

  await answered(20, 10);
  await settle();
  expect(side()).toBeNull();
  await answered(20, 20);
  await settle();
  expect(side()).toBeNull();

  await toggle();
  expect(side()).not.toBeNull();
}), 60_000);

test('a side chat saves where it was being read when another tab takes the panel', () => withSideChat(async ({ side, settle }) => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const { getSyncChildStores } = await import('@/sync/sync-refs');
  const { readSessionScrollPosition } = await import('@/components/chat/lib/scroll/sessionScrollMemory');
  const originals = ['getBoundingClientRect', 'clientHeight', 'scrollHeight'].map((name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const);
  const size = (value: number) => ({ configurable: true, get(this: HTMLElement) { return this.isConnected ? value : 0; } });
  Object.defineProperties(HTMLElement.prototype, {
    getBoundingClientRect: { configurable: true, value(this: HTMLElement) { return this.isConnected ? new DOMRect(0, 0, 600, 100) : new DOMRect(); } },
    clientHeight: size(500),
    scrollHeight: size(2000),
  });
  try {
    await act(async () => getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState((state) => ({
      message: { ...state.message, [SIDE]: [{ id: 'msg_1', sessionID: SIDE, role: 'user', time: { created: 1 }, agent: 'build', model: { providerID: 'p', modelID: 'm' } }] },
      part: { ...state.part, msg_1: [{ id: 'prt_1', messageID: 'msg_1', sessionID: SIDE, type: 'text', text: 'Hello' }] },
    })));
    await settle();
    const transcript = side()?.querySelector<HTMLElement>('[data-transcript]');
    const key = transcript?.dataset.sessionKey ?? '';
    expect(transcript?.querySelector('[data-message-id="msg_1"]')).not.toBeNull();
    if (transcript) transcript.scrollTop = 700;
    await act(async () => transcript?.dispatchEvent(new window.WheelEvent('wheel', { deltaY: -100, bubbles: true })));
    expect(readSessionScrollPosition(key)).toBeNull();

    await act(async () => useUIStore.getState().openContextPanelTab(directory, { mode: 'context' }));
    expect(side()).toBeNull();
    expect(readSessionScrollPosition(key)?.messageId).toBe('msg_1');
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, name);
    }
  }
}), 60_000);

const withPreparedChat = (run: (chat: {
  side: () => HTMLElement | null;
  toggle: () => Promise<void>;
  quiet: () => Promise<void>;
  answered: (idle: number, viewed: number) => Promise<void>;
}) => Promise<void>) => withSideChat(async ({ side, toggle, settle }) => {
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const { SessionMessageLoader } = await import('@/sync/session-message-loader');
  const prefetch = spyOn(SessionMessageLoader.prototype, 'prefetch').mockResolvedValue(undefined);
  const quiet = async () => {
    await act(async () => { jest.advanceTimersByTime(1_500); });
    await settle();
  };
  const answered = (idle: number, viewed: number) => act(async () => useGlobalSessionsStore.getState().upsertSession({
    id: SIDE, directory, projectID: 'repo', title: SIDE, time: { created: 1, updated: idle, idle, viewed },
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }));
  try {
    await answered(10, 10);
    await quiet();
    expect(side()).not.toBeNull();
    await run({ side, toggle, quiet, answered });
  } finally {
    prefetch.mockRestore();
  }
}, false);

test('a prepared side chat is not mounted in the switch back to its project, but at a quiet moment after it', () => withPreparedChat(async ({ side, quiet }) => {
  const { useContextWindowStore } = await import('@/lib/contextWindow/store');
  const go = (followedDirectory: string | null) => act(async () => useContextWindowStore.setState({ followedDirectory }));
  await go('/other');
  expect(side()).toBeNull();
  await go(null);
  expect(side()).toBeNull();
  await quiet();
  expect(side()).not.toBeNull();
}), 60_000);

test('a prepared side chat is built anew for a reply it has not shown, and that one opens', () => withPreparedChat(async ({ side, toggle, quiet, answered }) => {
  const before = side();
  await answered(20, 10);
  await quiet();
  const waiting = side();
  expect(waiting).not.toBeNull();
  expect(waiting === before).toBe(false);
  await toggle();
  expect(side() === waiting).toBe(true);
}), 60_000);
