import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { plugin } from 'bun';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { Session } from '@/lib/opencode/model';
import type { ChatDraftIdentity } from '@/lib/chatDraftPersistence';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  ...Object.fromEntries(([
    'Window', 'Node', 'Text', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement',
    'HTMLFormElement', 'Range', 'Selection', 'DocumentFragment', 'Event', 'KeyboardEvent', 'CompositionEvent',
    'MouseEvent', 'PointerEvent', 'FocusEvent', 'InputEvent', 'CustomEvent', 'MutationObserver',
    'ResizeObserver', 'IntersectionObserver', 'HTMLDivElement', 'HTMLSpanElement',
    'SVGElement', 'ShadowRoot', 'CSSStyleSheet', 'DOMParser',
  ] satisfies (keyof Window)[]).map((name) => [name, browser[name]])),
  matchMedia: browser.matchMedia.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  customElements: browser.customElements, IS_REACT_ACT_ENVIRONMENT: true,
});

// Timers and frames run on this clock, and only settle() moves it. A test spends no wall time waiting
// for the picker's debounce, and a slow machine cannot fire that debounce in the middle of typing.
// Zero-delay timers stay real: they are how the code yields, and settle() yields to them.
let clockNow = 0;
let lastClockId = 0;
const clockTimers = new Map<number, { due: number; run: () => void }>();
const onClock = (delay: number, run: () => void) => {
  clockTimers.set(--lastClockId, { due: clockNow + delay, run });
  return lastClockId;
};
const moveTimersToClock = <Id,>(owner: typeof globalThis | Window, realSetTimeout: (run: () => void) => Id, realClearTimeout: (id: never) => void) => Object.assign(owner, {
  setTimeout: (callback: (...args: unknown[]) => void, delay = 0, ...args: unknown[]) => {
    const run = () => callback(...args);
    return delay > 0 ? onClock(delay, run) : realSetTimeout(run);
  },
  clearTimeout: (id: never) => {
    if (!clockTimers.delete(id)) realClearTimeout(id);
  },
  requestAnimationFrame: (callback: (time: number) => void) => onClock(16, () => callback(clockNow)),
  cancelAnimationFrame: (id: number) => { clockTimers.delete(id); },
});
moveTimersToClock(globalThis, globalThis.setTimeout.bind(globalThis), globalThis.clearTimeout.bind(globalThis));
moveTimersToClock(browser, browser.setTimeout.bind(browser), browser.clearTimeout.bind(browser));

const DIRECTORY = '/mention-fixture';
const skillRequests: string[] = [];
let liveSessions: Session[] = [];
const location = { directory: DIRECTORY, project: { id: 'project', directory: DIRECTORY, canonical: DIRECTORY } };
// External catalogs and backend data are isolated; composer/editor/picker modules are real.
const responseFor = (input: RequestInfo | URL) => {
  const path = new URL(input instanceof Request ? input.url : input.toString(), 'http://localhost/').pathname;
  if (path === '/api/config/settings') return Response.json({ projects: [{ id: 'project', path: DIRECTORY }] });
  if (path === '/api/config/skills') {
    const url = new URL(input instanceof Request ? input.url : input.toString(), 'http://localhost/');
    const directory = url.searchParams.get('directory') ?? '';
    skillRequests.push(directory);
    const name = directory === DIRECTORY ? 'root-skill' : 'folder-skill';
    return Response.json({ skills: [{ id: name, name, path: `${directory}/.opencode/skills/${name}/SKILL.md`, scope: 'project' }] });
  }
  if (path === '/api/config/snippets') return Response.json([{ name: 'greet', content: 'Hello', aliases: [], filePath: `${DIRECTORY}/.opencode/snippets/greet.md`, source: 'project' }]);
  if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
  if (path.endsWith('/location')) return Response.json(location);
  if (path.endsWith('/session/active')) return Response.json({ data: {} });
  if (path === '/api/session') return Response.json({
    location,
    data: liveSessions.map((record) => ({ ...record, location: { directory: record.directory } })),
    cursor: {},
  });
  // A send reads the composer's session from the server before it switches the model.
  const composerSession = /^\/api\/session\/(ses_composer_\d+)$/.exec(path)?.[1];
  if (composerSession) return Response.json({
    location,
    data: { ...session(composerSession, 'Composer session'), model: { providerID: 'provider', id: 'model' }, location: { directory: DIRECTORY } },
  });
  if (path === '/api/config') return Response.json([]);
  // A queued goal is written to the session's metadata before its prompt.
  if (/^\/api\/openchamber\/sessions\/[^/]+\/metadata$/.test(path)) return Response.json({ metadata: {} });
  if (path === '/api/project') return Response.json([]);
  if (path === '/api/plugin') return Response.json({ location, data: [{ source: { type: 'builtin' }, features: {}, state: { status: 'active' } }] });
  if (path.endsWith('/vcs')) return Response.json({ data: { branch: { current: 'main', default: 'main' } } });
  if (path.endsWith('/session-warming')) return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
  return Response.json({ location, data: [] });
};
spyOn(globalThis, 'fetch').mockImplementation(async (input) => responseFor(input));

// Match the Vite-only import transforms in the sibling real-composer tests.
plugin({
  name: 'composer-mentions-vite-modules',
  setup(build) {
    build.onLoad({ filter: /useProviderLogo\.ts$/ }, ({ path }) => {
      const directory = resolve(dirname(path), '../assets/provider-logos');
      const logos = Object.fromEntries(readdirSync(directory).filter((name) => name.endsWith('.svg')).map((name) => [
        `../assets/provider-logos/${name}`, pathToFileURL(resolve(directory, name)).href,
      ]));
      return { contents: readFileSync(path, 'utf8').replace(/import\.meta\.glob<string>\([\s\S]*?\);/, `${JSON.stringify(logos)};`), loader: 'ts' };
    });
  },
});

const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { EditorView } = await import('@codemirror/view');
const { deleteCharBackward, undo } = await import('@codemirror/commands');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { ChatInput } = await import('../ChatInput');
const { SyncProvider } = await import('@/sync/sync-context');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useFileSearchStore } = await import('@/stores/useFileSearchStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { readChatDraft, writeChatDraft } = await import('@/lib/chatDraftPersistence');
const { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { useInlineCommentDraftStore, getInlineCommentDraftKey } = await import('@/stores/useInlineCommentDraftStore');
const { OpenCode } = await import('@opencode/client');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useCommandsStore, invalidateCommandsLoadCache } = await import('@/stores/useCommandsStore');
const { useSkillsStore, invalidateSkillsLoadCache } = await import('@/stores/useSkillsStore');
const { ChatColumnSessionContext, ChatColumnActionsContext } = await import('../chatColumnSession');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { rememberEffort } = await import('@/lib/modelEfforts');
const { useSelectionStore } = await import('@/sync/selection-store');
const { useUIStore } = await import('@/stores/useUIStore');
const { useMessageQueueStore, getMessageQueueKey } = await import('@/stores/messageQueueStore');
const { useSessionGoalArmStore } = await import('@/stores/useSessionGoalArmStore');
const { createContextPart } = await import('@/lib/messages/contextParts');
const { readLinkedReferences } = await import('../composer/linkedReferenceDrafts');
const attachmentInput = await import('@/sync/input-store');
const { setOptimisticRefs } = await import('@/sync/session-actions');

const sdk = OpenCode.make({ baseUrl: 'https://sync.test', fetch: async (request) => responseFor(request) });
// SAFETY: Same minimal offline runtime as sibling composer integration tests.
const runtimeAPIs = { runtime: { platform: 'web', isDesktop: false, isVSCode: false }, sourceControl: {} } as RuntimeAPIs;
const session = (id: string, title: string, archived = false): Session => ({
  id, title, directory: DIRECTORY, projectID: 'project', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 1, archived: archived ? 1 : undefined },
});
const review = session('ses_coder_review', 'coder review');
const overlap = session('ses_title_match', '清理zencoder/skills废弃文件夹', true);

const yieldToEventLoop = () => new Promise((resolve) => setTimeout(resolve, 0));
// Moves the clock past the picker's 180ms debounce, flushing React after each timer so that a timer
// or frame scheduled by its result still runs inside the same 260ms.
const settle = async () => {
  await act(yieldToEventLoop);
  const end = clockNow + 260;
  for (;;) {
    const next = [...clockTimers].filter(([, timer]) => timer.due <= end).sort(([, a], [, b]) => a.due - b.due)[0];
    if (!next) break;
    await act(async () => {
      clockTimers.delete(next[0]);
      clockNow = next[1].due;
      next[1].run();
      await yieldToEventLoop();
    });
  }
  clockNow = end;
};

type Composer = {
  sessionId: string;
  container: HTMLDivElement;
  view: InstanceType<typeof EditorView>;
  type: (text: string) => Promise<void>;
  key: (key: string) => Promise<void>;
  rows: () => HTMLElement[];
  choose: (text: string) => Promise<void>;
};

type ComposerOptions = { startDirectory: string | null; pinned?: boolean; column?: boolean };

// Bun starts the next test when one times out, but the timed-out body keeps running. Its act() would
// overlap the next test's, and React then stops rendering inside act() for the rest of the file, so
// one timeout fails every later test with "did not mount". The next test waits for that body.
let lastComposer: Promise<void> = Promise.resolve();
beforeEach(() => lastComposer.catch(() => {}));
const withComposer = (run: (composer: Composer) => Promise<void>, options?: ComposerOptions) => {
  lastComposer = mountComposer(run, options);
  return lastComposer;
};

let composerCount = 0;
const mountComposer = async (run: (composer: Composer) => Promise<void>, options?: ComposerOptions) => {
  useProjectsStore.setState({ projects: [{ id: 'project', path: DIRECTORY }] });
  const sessionId = `ses_composer_${++composerCount}`;
  useDirectoryStore.setState({ currentDirectory: DIRECTORY });
  useSessionUIStore.setState({
    currentSessionId: options ? null : sessionId,
    currentSessionDirectory: DIRECTORY,
    newSessionDraft: {
      ...useSessionUIStore.getState().newSessionDraft,
      open: Boolean(options && !options.column), draftId: composerCount, target: 'project', parentID: null,
      selectedProjectId: null, directoryOverride: DIRECTORY, bootstrapPendingDirectory: null,
      worktreeStartDirectory: options ? { worktreeRoot: DIRECTORY, directory: options.startDirectory } : null,
    },
  });
  useConfigStore.setState({
    currentProviderId: 'provider', currentModelId: 'model', isConnected: true, hasEverConnected: true,
    agents: [{
      id: 'coder', name: 'coder', displayName: 'coder', mode: 'subagent', description: 'Synthetic coder',
      hidden: false, permissions: [], request: { settings: {}, headers: {}, body: {} },
    }],
  });
  useFileSearchStore.setState({ searchFiles: async () => [] });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <RuntimeAPIContext.Provider value={runtimeAPIs}><ThemeSystemProvider><I18nProvider>
        <SyncProvider sdk={sdk} directory={DIRECTORY}>
          <ChatColumnSessionContext.Provider value={options?.pinned || options?.column ? { sessionId, directory: DIRECTORY } : null}>
            <ChatColumnActionsContext.Provider value={{ pinned: Boolean(options?.pinned), openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} }}>
              <ChatInput />
            </ChatColumnActionsContext.Provider>
          </ChatColumnSessionContext.Provider>
        </SyncProvider>
      </I18nProvider></ThemeSystemProvider></RuntimeAPIContext.Provider>,
    ));
    await settle();
    await act(async () => useGlobalSessionsStore.getState().applySnapshot([], [review, overlap]));
    const content = container.querySelector<HTMLElement>('.cm-content');
    const view = content && EditorView.findFromDOM(content);
    if (!view || !content) throw new Error('The real composer editor did not mount');
    const rows = () => Array.from(container.querySelectorAll<HTMLElement>('.cursor-pointer.typography-ui-label'));
    setOptimisticRefs(() => {}, () => {});
    await run({
      sessionId, container, view, rows,
      type: async (text) => {
        for (const character of text) {
          await act(async () => view.dispatch({
            changes: { from: view.state.selection.main.from, to: view.state.selection.main.to, insert: character },
            selection: { anchor: view.state.selection.main.from + character.length }, userEvent: 'input.type',
          }));
        }
        await settle();
      },
      key: async (key) => {
        await act(async () => content.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
        await settle();
      },
      choose: async (text) => {
        const row = rows().find((row) => row.textContent?.includes(text));
        if (!row) throw new Error(`Missing actual picker result: ${text}`);
        await act(async () => row.dispatchEvent(new MouseEvent('click', { bubbles: true })));
        await settle();
      },
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
};

afterAll(() => browser.close());

// The client decides the model and agent writes inside its send order; the stub does the same and keeps the result on the call.
const sendResolvingSelection = async (params: Parameters<typeof opencodeClient.sendMessage>[0]) => {
  Object.assign(params, await params.resolveSelection?.());
  return 'msg';
};

test('a picker choice during attachment preparation survives the composer send', async () => {
  const originalFetch = globalThis.fetch;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  // FileReader is browser-owned; the mention read and composer submit stay real.
  const prepare = spyOn(attachmentInput, 'prepareLocalAttachments').mockImplementation(async (file) => [{
    id: 'shot', file, filename: file.name, mimeType: 'image/png', size: file.size,
    dataUrl: 'data:image/png;base64,c2hvdA==', source: 'local',
  }]);
  let release!: (response: Response) => void;
  let started!: () => void;
  const preparing = new Promise<void>((resolve) => { started = resolve; });
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('/api/fs/raw')) {
      started();
      return new Promise<Response>((resolve) => { release = resolve; });
    }
    return originalFetch(input, init);
  };
  try {
    await withComposer(async ({ container, type, choose }) => {
      useFileSearchStore.setState({ searchFiles: async () => [{ name: 'shot.png', path: `${DIRECTORY}/shot.png`, relativePath: 'shot.png' }] });
      await type('@shot');
      await choose('shot.png');
      await act(async () => {
        // What the effort picker does: the level is this session's pick.
        useConfigStore.setState({ currentVariant: 'low' });
        rememberEffort('provider', 'model', 'low');
        useSelectionStore.getState().pickSessionModel(useSessionUIStore.getState().currentSessionId!, 'provider', 'model');
      });
      await act(async () => {
        container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await preparing;
        rememberEffort('provider', 'model', 'high');
        release(new Response('image bytes'));
      });
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(send.mock.calls[0]?.[0].model?.variant).toBe('low');
      expect(useUIStore.getState().lastUsedEfforts['provider/model']).toBe('high');
    });
  } finally {
    globalThis.fetch = originalFetch;
    prepare.mockRestore();
    send.mockRestore();
  }
});

const clickQueuedSend = async (container: HTMLElement) => {
  const group = container.querySelector('[role="group"][aria-label="Queued messages"]');
  const button = Array.from(group?.querySelectorAll('button') ?? []).find((button) => button.textContent?.trim() === 'send');
  if (!button) throw new Error('The queued row has no send button');
  await act(async () => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await settle();
};

test('the queued row Send preserves the newer remembered effort', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  const queued = { id: 'queued-effort', content: 'queued low', text: 'queued low', createdAt: 1, sendConfig: { providerID: 'provider', modelID: 'model', variant: 'low' } };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  try {
    await withComposer(async ({ sessionId, container }) => {
      await act(async () => {
        rememberEffort('provider', 'model', 'high');
        const key = getMessageQueueKey({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId });
        useMessageQueueStore.setState({ queuedMessages: { [key]: [queued] } });
      });
      await clickQueuedSend(container);
      expect(take.mock.calls.length).toBe(1);
      expect(send.mock.calls.length).toBe(1);
      expect(send.mock.calls[0]?.[0].model?.variant).toBe('low');
      expect(useUIStore.getState().lastUsedEfforts['provider/model']).toBe('high');
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    take.mockRestore();
    send.mockRestore();
  }
});

test('the queued row Send that fails puts the message back in the composer with its file, issue and goal', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockRejectedValue(new Error('session.prompt failed: unexpected status'));
  const notes = {
    id: 'queued-notes', file: new File(['attached note'], 'notes.txt', { type: 'text/plain' }), filename: 'notes.txt',
    mimeType: 'text/plain', size: 13, source: 'local' as const, dataUrl: 'data:text/plain;base64,YXR0YWNoZWQgbm90ZQ==',
  };
  const issue = createContextPart({ kind: 'repository-issue', number: 12, title: 'Login fails on Safari', url: 'https://example.test/issues/12' }, 'Issue #12');
  const queued = {
    id: 'queued-fails', content: 'queued follow up', text: 'queued follow up', createdAt: 1, attachments: [notes],
    context: [{ kind: 'context' as const, ...issue }], goal: { tokenBudget: null }, sendConfig: { providerID: 'provider', modelID: 'model' },
  };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  try {
    await withComposer(async ({ sessionId, container, view }) => {
      const identity = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(identity)]: [queued] } }));
      await clickQueuedSend(container);
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe('queued follow up [notes.txt] https://example.test/issues/12');
      expect(attachmentInput.useInputStore.getState().attachedFiles.map(({ filename }) => filename)).toEqual(['notes.txt']);
      expect(readLinkedReferences(identity).map((reference) => reference.kind === 'repository-issue' && reference.number)).toEqual([12]);
      expect(useSessionGoalArmStore.getState().armed).toBe(true);
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    useSessionGoalArmStore.getState().setArmed(false);
    take.mockRestore();
    send.mockRestore();
  }
});

test('a failed send that took two queued messages with the same text puts both back in the composer', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockRejectedValue(new Error('session.prompt failed: unexpected status'));
  const first = { id: 'queued-same-1', content: 'continue', text: 'continue', createdAt: 1, sendConfig: { providerID: 'provider', modelID: 'model' } };
  const second = { ...first, id: 'queued-same-2', createdAt: 2 };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([first, second]);
  try {
    await withComposer(async ({ sessionId, container, view }) => {
      const identity = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(identity)]: [first] } }));
      await clickQueuedSend(container);
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe('continue\n\ncontinue');
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    take.mockRestore();
    send.mockRestore();
  }
});

test('a queued row Send that fails after a server switch restores its comment only under the server it was taken from', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  const quote = createContextPart({ kind: 'file-quote', fileLabel: 'src/app.ts', quote: 'const answer = 42;', text: 'Why 42?' });
  const queued = {
    id: 'queued-runtime', content: 'queued follow up', text: 'queued follow up', createdAt: 1,
    context: [{ kind: 'context' as const, ...quote }], sendConfig: { providerID: 'provider', modelID: 'model' },
  };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  const apiBaseUrl = getRuntimeApiBaseUrl();
  const runtimeKey = getRuntimeKey();
  try {
    await withComposer(async ({ sessionId, container }) => {
      const identity = { runtimeKey, directory: DIRECTORY, sessionId };
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(identity)]: [queued] } }));
      await clickQueuedSend(container);
      expect(send.mock.calls.length).toBe(1);
      await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://queue-other.test', runtimeKey: 'queue-other' }));
      await settle();
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      const drafts = useInlineCommentDraftStore.getState().drafts;
      expect(drafts[getInlineCommentDraftKey(runtimeKey, DIRECTORY, sessionId)!]?.map(({ text }) => text)).toEqual(['Why 42?']);
      expect(drafts[getInlineCommentDraftKey('queue-other', DIRECTORY, sessionId)!]).toBeUndefined();
    });
  } finally {
    switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
    useMessageQueueStore.setState({ queuedMessages: {} });
    useInlineCommentDraftStore.setState({ drafts: {} });
    take.mockRestore();
    send.mockRestore();
  }
});

test('a queued row Send that fails after a session switch restores the text to its own draft and keeps its goal and note out of the shown one', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  const queued = {
    id: 'queued-switch', content: 'queued follow up', text: 'queued follow up', createdAt: 1,
    context: [{ kind: 'synthetic' as const, text: 'conflict note' }], goal: { tokenBudget: null }, sendConfig: { providerID: 'provider', modelID: 'model' },
  };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  try {
    await withComposer(async ({ sessionId, container, view }) => {
      const identity = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(identity)]: [queued] } }));
      await clickQueuedSend(container);
      expect(send.mock.calls.length).toBe(1);
      await act(async () => useSessionUIStore.setState({ currentSessionId: `${sessionId}_other` }));
      await settle();
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      expect(readChatDraft(identity).text).toBe('queued follow up');
      expect(view.state.doc.toString()).toBe('');
      expect(useSessionGoalArmStore.getState().armed).toBe(false);
      expect(attachmentInput.useInputStore.getState().getPendingSyntheticParts(null)).toBeNull();
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      expect(view.state.doc.toString()).toBe('queued follow up');
      expect(useSessionGoalArmStore.getState().armed).toBe(true);
      expect(attachmentInput.useInputStore.getState().getPendingSyntheticParts(null)?.map(({ text }) => text)).toEqual(['conflict note']);
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    useSessionGoalArmStore.getState().setArmed(false);
    take.mockRestore();
    send.mockRestore();
  }
});

// The input method writes into the first line's DOM, as a browser does, so CodeMirror reads it as composed text.
// CodeMirror reads some DOM changes a frame late on purpose, such as Android Chrome's composition end: its DOMObserver
// holds the read while delayedFlush keeps a frame id and reads in that frame. This file's frame ids are negative, so the
// test holds the read the same way itself.
const holdDomReadForAFrame = (view: InstanceType<typeof EditorView>) => {
  const observer = 'observer' in view ? view.observer : null;
  if (!(observer instanceof Object) || !('delayedFlush' in observer) || !('flush' in observer) || !(observer.flush instanceof Function)) {
    throw new Error('CodeMirror no longer holds a DOM read in delayedFlush');
  }
  const flush = observer.flush;
  observer.delayedFlush = 1;
  requestAnimationFrame(() => {
    observer.delayedFlush = -1;
    flush.call(observer);
  });
};

const compose = (content: HTMLElement) => ({
  start: () => act(async () => content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))),
  write: (line: string) => act(async () => { content.querySelector('.cm-line')!.textContent = line; await yieldToEventLoop(); }),
  end: () => act(async () => content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))),
});

test('the first Send after a composition sends the failed message the composition held back', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage')
    .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
    .mockImplementation(sendResolvingSelection);
  try {
    await withComposer(async ({ container, view, type, key }) => {
      const content = container.querySelector<HTMLElement>('.cm-content')!;
      const ime = compose(content);
      await type('first message');
      await key('Enter');
      await ime.start();
      await ime.write('にほ');
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      expect(view.state.doc.toString()).toBe('にほ');
      await act(async () => content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true })));
      await settle();
      expect(send.mock.calls.length).toBe(1);
      await ime.write('日本');
      await act(async () => {
        content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });
      await settle();
      expect(send.mock.calls.length).toBe(2);
      expect(send.mock.calls[1]?.[0].text).toBe('日本\n\nfirst message');
    });
  } finally {
    send.mockRestore();
  }
});

test('a Send click while the composition never reported its end sends the failed message the composition held back', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage')
    .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
    .mockImplementation(sendResolvingSelection);
  try {
    await withComposer(async ({ container, view, type, key }) => {
      const ime = compose(container.querySelector<HTMLElement>('.cm-content')!);
      await type('first message');
      await key('Enter');
      await ime.start();
      await ime.write('にほ');
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      expect(view.compositionStarted).toBe(true);
      await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      await settle();
      expect(send.mock.calls.length).toBe(2);
      expect(send.mock.calls[1]?.[0].text).toBe('にほ\n\nfirst message');
    });
  } finally {
    send.mockRestore();
  }
});

// Chrome for Android announces Backspace only in beforeinput; CodeMirror defers it to the next frame, before any
// DOM change, and applies it there. This file's frame ids are negative, so the test defers it the same way itself.
const deferBackspace = (content: HTMLElement, view: InstanceType<typeof EditorView>) => {
  content.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' }));
  requestAnimationFrame(() => { deleteCharBackward(view); });
};

for (const [via, submit] of [
  ['Send', (container: HTMLElement) => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))],
  ['a skill preset', () => attachmentInput.useInputStore.getState().requestPresetSubmit('Review this', 'skill')],
] as const) {
  test(`${via} right after a deferred Backspace sends the text after it with the failed message`, async () => {
    let fail!: (error: Error) => void;
    const send = spyOn(opencodeClient, 'sendMessage')
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
      .mockImplementation(sendResolvingSelection);
    try {
      await withComposer(async ({ container, view, type, key }) => {
        const content = container.querySelector<HTMLElement>('.cm-content')!;
        const ime = compose(content);
        await type('first message');
        await key('Enter');
        await ime.start();
        await ime.write('にほ');
        await act(async () => fail(new Error('session.prompt failed: unexpected status')));
        await ime.end();
        await settle();
        expect(view.state.doc.toString()).toBe('にほ\n\nfirst message');
        await act(async () => {
          view.dispatch({ selection: { anchor: 2 } });
          deferBackspace(content, view);
          submit(container);
        });
        await settle();
        expect(send.mock.calls.length).toBe(2);
        expect(send.mock.calls[1]?.[0].text).toBe(`${via === 'Send' ? '' : 'Review this\n'}に\n\nfirst message`);
      });
    } finally {
      send.mockRestore();
    }
  });
}

test('a Send click before the editor read the last committed character sends it with the failed message', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage')
    .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
    .mockImplementation(sendResolvingSelection);
  try {
    await withComposer(async ({ container, view, type, key }) => {
      const content = container.querySelector<HTMLElement>('.cm-content')!;
      const ime = compose(content);
      await type('first message');
      await key('Enter');
      await ime.start();
      await ime.write('にほ');
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      await act(async () => {
        holdDomReadForAFrame(view);
        content.querySelector('.cm-line')!.textContent = '日本';
        content.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: '日本' }));
        content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '日本' }));
        container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await settle();
      expect(send.mock.calls.length).toBe(2);
      expect(send.mock.calls[1]?.[0].text).toBe('日本\n\nfirst message');
      expect(view.state.doc.toString()).toBe('');
    });
  } finally {
    send.mockRestore();
  }
});

test('a skill preset submitted during a composition sends the failed message the composition held back', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage')
    .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
    .mockImplementation(sendResolvingSelection);
  try {
    await withComposer(async ({ container, type, key }) => {
      const ime = compose(container.querySelector<HTMLElement>('.cm-content')!);
      await type('first message');
      await key('Enter');
      await ime.start();
      await ime.write('にほ');
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      await act(async () => attachmentInput.useInputStore.getState().requestPresetSubmit('Review this', 'skill'));
      await settle();
      expect(send.mock.calls.length).toBe(2);
      expect(send.mock.calls[1]?.[0].text).toBe('Review this\nにほ\n\nfirst message');
    });
  } finally {
    send.mockRestore();
  }
});

test('a skill preset waiting for the editor to read its input stops when the user opens another session', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  try {
    await withComposer(async ({ sessionId, container, view, type }) => {
      const other = `${sessionId}_other`;
      const otherDraft = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId: other };
      writeChatDraft(otherDraft, 'B draft', []);
      const content = container.querySelector<HTMLElement>('.cm-content')!;
      await type('note for A');
      await act(async () => {
        holdDomReadForAFrame(view);
        content.querySelector('.cm-line')!.textContent = 'note for A!';
        content.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '!' }));
        attachmentInput.useInputStore.getState().requestPresetSubmit('Review this', 'skill');
      });
      await act(async () => useSessionUIStore.setState({ currentSessionId: other }));
      await settle();
      expect(send.mock.calls.length).toBe(0);
      expect(readChatDraft(otherDraft).text).toBe('B draft');
    });
  } finally {
    send.mockRestore();
  }
});

test('a session switch during a composition keeps the held failed message with its own session', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  try {
    await withComposer(async ({ sessionId, container, view, type, key }) => {
      const other = `${sessionId}_other`;
      const otherDraft = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId: other };
      writeChatDraft(otherDraft, 'B draft', []);
      const content = container.querySelector<HTMLElement>('.cm-content')!;
      const ime = compose(content);
      await type('first message');
      await key('Enter');
      await ime.start();
      await ime.write('にほ');
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      await ime.write('にほん');
      await act(async () => useSessionUIStore.setState({ currentSessionId: other }));
      await settle();
      await ime.write('にほんご');
      await settle();
      await settle();
      expect(readChatDraft(otherDraft).text).toBe('B draft');
      await ime.end();
      await settle();
      expect(view.state.doc.toString()).toBe('B draft');
      await act(async () => { undo(view); });
      expect(view.state.doc.toString()).toBe('B draft');
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      expect(view.state.doc.toString()).toBe('にほん\n\nfirst message');
    });
  } finally {
    send.mockRestore();
  }
});

test('a composer closed during a composition saves the held failed message with its draft', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  let draft: ChatDraftIdentity | null = null;
  try {
    await withComposer(async ({ sessionId, container, type, key }) => {
      draft = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      const ime = compose(container.querySelector<HTMLElement>('.cm-content')!);
      await type('first message');
      await key('Enter');
      await ime.start();
      await ime.write('にほ');
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      await ime.write('にほん');
    });
    expect(readChatDraft(draft).text).toBe('にほん\n\nfirst message');
  } finally {
    send.mockRestore();
  }
});

test('a failed send with a queued follow-up gives both back during a composition', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  const queued = { id: 'queued-follow', content: 'queued follow up', text: 'queued follow up', createdAt: 1, sendConfig: { providerID: 'provider', modelID: 'model' } };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  try {
    await withComposer(async ({ sessionId, container, view, type, key }) => {
      const identity = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(identity)]: [queued] } }));
      const ime = compose(container.querySelector<HTMLElement>('.cm-content')!);
      await type('first message');
      await key('Enter');
      await ime.start();
      await ime.write('にほ');
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      await ime.end();
      await settle();
      expect(view.state.doc.toString()).toBe('にほ\n\nqueued follow up\n\nfirst message');
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    take.mockRestore();
    send.mockRestore();
  }
});

test('hand-typed @coder review keeps the session selectable even after coder becomes a chip', async () => {
  await withComposer(async ({ container, view, type, rows, choose }) => {
    await type('@coder ');
    expect(container.querySelector('[data-mention-name="coder"]')).not.toBeNull();
    await type('review');
    expect(view.state.doc.toString()).toBe('@coder review');
    expect(rows().some((row) => row.textContent?.includes(review.title))).toBe(true);
    await choose(review.title);
    expect(view.state.doc.toString()).toBe(`openchamber://session/${review.id} `);
    expect(container.querySelector(`[title="${review.title}"]`)).not.toBeNull();
    expect(rows().length).toBe(0);
  });
});

test('Enter completes an agent query before the next frame and later s/k cannot reopen it', async () => {
  await withComposer(async ({ container, view, type, key, rows }) => {
    await type('@cod');
    await key('Enter');
    expect(view.state.doc.toString()).toBe('@coder ');
    expect(container.querySelector('[data-mention-name="coder"]')).not.toBeNull();
    expect(rows().length).toBe(0);
    await type('s');
    expect(rows().length).toBe(0);
    await type('k');
    expect(view.state.doc.toString()).toBe('@coder sk');
    expect(rows().length).toBe(0);
  });
});

test('an agent query typed before the frame after a skill pick keeps its suggestions and its place', async () => {
  invalidateSkillsLoadCache(DIRECTORY);
  useSkillsStore.setState({ skills: [], skillsByDirectory: {} });
  await withComposer(async ({ container, view, type, rows }) => {
    await type('$root');
    expect(rows().some((row) => row.textContent?.includes('root-skill'))).toBe(true);
    // No settle() between the pick and the typing: the clock stands still, so no frame runs between them.
    await act(async () => view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })));
    expect(view.state.doc.toString()).toBe('$root-skill ');
    await act(async () => view.dispatch({
      changes: { from: view.state.selection.main.from, insert: '@cod' },
      selection: { anchor: view.state.selection.main.from + 4 }, userEvent: 'input.type',
    }));
    await type('');
    expect(view.state.doc.toString()).toBe('$root-skill @cod');
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
    expect(container.querySelector('[title="$root-skill"]')).not.toBeNull();
    expect(rows().some((row) => row.textContent?.includes('@coder'))).toBe(true);
  });
});

test('a picked snippet replaces its typed name and leaves the caret after it', async () => {
  await withComposer(async ({ view, type, key }) => {
    await type('say #gre');
    await key('Enter');
    expect(view.state.doc.toString()).toBe('say #greet ');
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
    await type('now');
    expect(view.state.doc.toString()).toBe('say #greet now');
  });
});

test('click completion survives Escape and ordinary text while fresh @ and reference edits still search', async () => {
  await withComposer(async ({ view, type, key, rows, choose }) => {
    await type('@cod');
    await choose('@coder');
    await key('Escape');
    await type('s');
    expect(rows().length).toBe(0);
    await type('k');
    expect(rows().length).toBe(0);
    await type(' @cod');
    expect(rows().some((row) => row.textContent?.startsWith('@coder'))).toBe(true);
    // An intentional edit of the first reference asks for completion again.
    await act(async () => view.dispatch({
      changes: { from: 5, to: 6 }, selection: { anchor: 5 }, userEvent: 'delete.backward',
    }));
    await settle();
    expect(view.state.doc.toString()).toBe('@code sk @cod');
    expect(rows().some((row) => row.textContent?.startsWith('@coder'))).toBe(true);
  });
});

// #7000: a keyboard that composes the typed word is still composing when a command row's touch pick runs.
test('a command tapped while the keyboard still composes the typed word replaces it', async () => {
  await withComposer(async ({ view, type, rows }) => {
    await type('/summ');
    view.focus();
    await act(async () => view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
    expect(view.compositionStarted).toBe(true);
    const row = rows().find((row) => row.textContent?.includes('/summary'));
    for (const name of ['pointerdown', 'pointerup']) {
      await act(async () => row!.dispatchEvent(new PointerEvent(name, { pointerType: 'touch', bubbles: true, cancelable: true })));
    }
    await settle();
    expect(view.state.doc.toString()).toBe('/summary ');
    expect(view.state.selection.main.head).toBe('/summary '.length);
    expect(rows().length).toBe(0);
    await act(async () => view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    await settle();
    await type('arg');
    expect(view.state.doc.toString()).toBe('/summary arg');
  });
});

test('Tab keeps its existing selection behavior and completes that occurrence', async () => {
  await withComposer(async ({ view, type, key, rows }) => {
    await type('@cod');
    await key('Tab');
    expect(view.state.doc.toString()).toBe('@coder ');
    await type('sk');
    expect(view.state.doc.toString()).toBe('@coder sk');
    expect(rows().length).toBe(0);
  });
});

const fileScenario = async (relativePath: string, directory: boolean, selectWithEnter: boolean) => {
  await withComposer(async ({ container, view, type, key, rows, choose }) => {
    const name = relativePath.split('/').filter(Boolean).pop() ?? relativePath;
    useFileSearchStore.setState({ searchFiles: async (_directory, _query, _limit, options) => (
      (options?.type === 'directory') === directory
        ? [{ name, path: `${DIRECTORY}/${relativePath}`, relativePath }]
        : []
    ) });
    useGlobalSessionsStore.getState().applySnapshot([], [session('ses_file_overlap', `${relativePath} skills`)]);
    await type('@des');
    if (selectWithEnter) {
      const index = rows().findIndex((row) => row.textContent?.includes(name));
      expect(index >= 0).toBe(true);
      for (let i = 0; i < index; i++) await key('ArrowDown');
      await key('Enter');
    } else await choose(name);
    expect(view.state.doc.toString()).toBe(`@${relativePath} `);
    expect(container.querySelector(`[data-mention-name="${relativePath}"]`)).not.toBeNull();
    expect(rows().length).toBe(0);
    await type('sk');
    expect(view.state.doc.toString()).toBe(`@${relativePath} sk`);
    expect(container.querySelector(`[data-mention-name="${relativePath}"]`)).not.toBeNull();
    expect(rows().length).toBe(0);
  });
};

test('clicking a file completes its query without changing the reference', async () => {
  await fileScenario('design.ts', false, false);
});

test('Enter on a directory completes its query without changing the reference', async () => {
  await fileScenario('design/', true, true);
});

test('a selected path containing spaces stays one reference after continuing prose', async () => {
  await fileScenario('design notes/overview.md', false, false);
});

test('file chips use the latest confirmed paths after draft persistence', async () => {
  await withComposer(async ({ container, view, type, choose }) => {
    useFileSearchStore.setState({ searchFiles: async (_directory, _query, _limit, options) => (
      options?.type === 'directory' ? [] : [
        { name: 'file name.png', path: `${DIRECTORY}/docs/file name.png`, relativePath: 'docs/file name.png' },
        { name: 'other file.png', path: `${DIRECTORY}/other file.png`, relativePath: 'other file.png' },
      ]
    ) });
    await type('Please ');
    // Advance the controlled clock past the draft's 500ms persistence debounce.
    await settle();
    await type('@file');
    await choose('docs/file name.png');
    await type('inspect');
    expect(container.querySelector('[title^="@docs/file name.png"]')?.textContent).toBe('file name.png');
    expect(container.querySelector('[title^="@docs/file\n"]')).toBeNull();

    await settle();
    await type(' and @other');
    await choose('other file.png');
    await type('too');
    expect(container.querySelector('[title^="@other file.png"]')?.textContent).toBe('other file.png');
    expect(view.state.doc.toString()).toBe('Please @docs/file name.png inspect and @other file.png too');
  });
});

test('completion follows text inserted before it and is removed with the reference', async () => {
  await withComposer(async ({ view, type, key, rows }) => {
    await type('@cod');
    await key('Enter');
    await act(async () => view.dispatch({ selection: { anchor: 0 } }));
    await type('Please ');
    await act(async () => view.dispatch({ selection: { anchor: view.state.doc.length } }));
    await type('sk');
    expect(view.state.doc.toString()).toBe('Please @coder sk');
    expect(rows().length).toBe(0);
    await act(async () => view.dispatch({ selection: { anchor: 7, head: view.state.doc.length } }));
    await type('@coder review');
    expect(rows().some((row) => row.textContent?.includes(review.title))).toBe(true);
  });
});

test('switching same-text composer documents clears completion without auto-opening a restored draft', async () => {
  await withComposer(async ({ sessionId, view, type, key, rows }) => {
    await type('@cod');
    await key('Enter');
    writeChatDraft({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId: `${sessionId}_other` }, '@coder ', []);
    await act(async () => useSessionUIStore.setState({ currentSessionId: `${sessionId}_other`, currentSessionDirectory: DIRECTORY }));
    await settle();
    expect(view.state.doc.toString()).toBe('@coder ');
    expect(rows().length).toBe(0);
    await act(async () => view.dispatch({ selection: { anchor: view.state.doc.length } }));
    await type('review');
    expect(rows().some((row) => row.textContent?.includes(review.title))).toBe(true);
    await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId, currentSessionDirectory: DIRECTORY }));
    await settle();
    expect(view.state.doc.toString()).toBe('@coder ');
    expect(rows().length).toBe(0);
  });
});

const withPendingDraft = async (run: (composer: Composer, discovery: { commandDirectories: () => (string | null | undefined)[]; searches: string[] }) => Promise<void>) => {
  const commands = spyOn(opencodeClient, 'listCommands').mockImplementation(async () => [{ name: 'folder-command', description: 'Fixture command' }]);
  invalidateCommandsLoadCache();
  invalidateSkillsLoadCache(DIRECTORY);
  invalidateSkillsLoadCache(`${DIRECTORY}/ai`);
  useCommandsStore.setState({ commandsByDirectory: {} });
  useSkillsStore.setState({ skills: [], skillsByDirectory: {} });
  skillRequests.length = 0;
  const searches: string[] = [];
  try {
    await withComposer(async (composer) => {
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory).toEqual({ worktreeRoot: DIRECTORY, directory: null });
      useFileSearchStore.setState({ searchFiles: async (directory) => { searches.push(directory); return []; } });
      await run(composer, { commandDirectories: () => commands.mock.calls.map(([directory]) => directory), searches });
    }, { startDirectory: null });
  } finally {
    commands.mockRestore();
  }
};

test('a pending worktree draft does no discovery', async () => {
  await withPendingDraft(async ({ view, type, key, rows }, { commandDirectories, searches }) => {
    await type('/folder');
    expect(rows().some((row) => row.textContent?.includes('folder-command'))).toBe(false);
    await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } }));
    await type('$root');
    expect(rows().some((row) => row.textContent?.includes('root-skill'))).toBe(false);
    await key('Escape');
    await type(' @file');
    expect(searches).toEqual([]);
    expect(commandDirectories()).toEqual([]);
    expect(skillRequests).toEqual([]);
  });
});

test('once a pending worktree draft has its start folder, commands, skills and files use it', async () => {
  await withPendingDraft(async ({ view, type, key, rows }, { commandDirectories, searches }) => {
    await act(async () => {
      const draft = useSessionUIStore.getState().newSessionDraft;
      useSessionUIStore.getState().setDraftWorktreeStartDirectory(draft.draftId, DIRECTORY, `${DIRECTORY}/ai`);
    });
    await settle();
    expect(commandDirectories()).toEqual([`${DIRECTORY}/ai`]);
    expect(skillRequests).toEqual([`${DIRECTORY}/ai`]);
    await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } }));
    await type('/folder');
    expect(rows().some((row) => row.textContent?.includes('folder-command'))).toBe(true);
    await key('Escape');
    await type(' @file');
    expect(searches.length).toBeGreaterThan(0);
    expect(new Set(searches)).toEqual(new Set([`${DIRECTORY}/ai`]));
    await key('Escape');
    await type(' $folder');
    expect(rows().some((row) => row.textContent?.includes('folder-skill'))).toBe(true);
    expect(rows().some((row) => row.textContent?.includes('root-skill'))).toBe(false);
  });
});

for (const pinned of [false, true]) {
  test(pinned ? 'a pinned composer ignores the neighboring pending draft' : 'a root fallback is used by composer discovery', async () => {
    const commands = spyOn(opencodeClient, 'listCommands').mockImplementation(async () => []);
    invalidateCommandsLoadCache();
    invalidateSkillsLoadCache(DIRECTORY);
    useCommandsStore.setState({ commandsByDirectory: {} });
    useSkillsStore.setState({ skills: [], skillsByDirectory: {} });
    skillRequests.length = 0;
    const searches: string[] = [];
    try {
      await withComposer(async ({ type, rows }) => {
        useFileSearchStore.setState({ searchFiles: async (directory) => { searches.push(directory); return []; } });
        expect(commands.mock.calls.map(([directory]) => directory)).toEqual(pinned ? [] : [DIRECTORY]);
        expect(skillRequests).toEqual(pinned ? [] : [DIRECTORY]);
        await type('@file');
        expect(searches.length).toBeGreaterThan(0);
        expect(new Set(searches)).toEqual(new Set([DIRECTORY]));
        await type(' $root');
        expect(rows().some((row) => row.textContent?.includes('root-skill'))).toBe(true);
      }, { startDirectory: pinned ? null : DIRECTORY, pinned });
    } finally {
      commands.mockRestore();
    }
  });
}

for (const pinned of [false, true]) {
  for (const otherStore of [false, true]) {
    test(`a ${pinned ? 'pinned' : 'main'} column follows a session arriving in ${otherStore ? 'another' : 'its hinted'} live store`, async () => {
      const send = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
      const commands = spyOn(opencodeClient, 'listCommands').mockResolvedValue([{ name: 'folder-command', description: 'Fixture command' }]);
      const folder = `${DIRECTORY}/ai`;
      invalidateCommandsLoadCache();
      invalidateSkillsLoadCache(folder);
      useCommandsStore.setState({ commandsByDirectory: {} });
      useSkillsStore.setState({ skills: [], skillsByDirectory: {} });
      try {
        await withComposer(async ({ sessionId, container, view, type, key, choose, rows }) => {
          const searches: string[] = [];
          useFileSearchStore.setState({ searchFiles: async (directory) => { searches.push(directory); return []; } });
          await act(async () => {
            useSessionUIStore.setState({ worktreeMetadata: new Map([[sessionId, { path: DIRECTORY, projectDirectory: DIRECTORY, branch: 'test', label: 'test' }]]) });
          });
          await settle();
          await act(async () => {
            liveSessions = [{ ...session(sessionId, 'Folder session'), directory: folder }];
            const child = getSyncChildStores().ensureChild(otherStore ? folder : DIRECTORY, { bootstrap: false });
            child.setState({ session: liveSessions, sessionTotal: 1 });
          });
          await type('/folder');
          expect(rows().some((row) => row.textContent?.includes('folder-command'))).toBe(true);
          expect(commands.mock.calls.map(([directory]) => directory)).toEqual([folder]);
          await key('Escape');
          await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } }));
          await type('@file');
          expect(searches.length).toBeGreaterThan(0);
          expect(new Set(searches)).toEqual(new Set([folder]));
          await key('Escape');
          await type(' $folder');
          await choose('folder-skill');
          expect(container.querySelector('[title="$folder-skill"]')).not.toBeNull();
          await key('Enter');
          expect(send.mock.calls.length).toBe(1);
          expect(send.mock.calls[0]?.[9]?.skills?.names).toEqual(['folder-skill']);
        }, { startDirectory: null, pinned, column: true });
      } finally {
        liveSessions = [];
        send.mockRestore();
        commands.mockRestore();
      }
    });
  }
}

test('opening an existing composer leaves command and skill discovery lazy', async () => {
  const commands = spyOn(opencodeClient, 'listCommands').mockResolvedValue([]);
  invalidateCommandsLoadCache();
  invalidateSkillsLoadCache(DIRECTORY);
  useCommandsStore.setState({ commandsByDirectory: {} });
  useSkillsStore.setState({ skills: [], skillsByDirectory: {} });
  skillRequests.length = 0;
  try {
    await withComposer(async ({ type }) => {
      expect(commands.mock.calls).toEqual([]);
      expect(skillRequests).toEqual([]);
      await type('/fixture');
      expect(commands.mock.calls.map(([directory]) => directory)).toEqual([DIRECTORY]);
      expect(skillRequests).toEqual([]);
    });
  } finally {
    commands.mockRestore();
  }
});
