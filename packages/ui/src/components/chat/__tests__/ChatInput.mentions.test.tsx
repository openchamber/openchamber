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
  if (path === '/api/magic-prompts') return Response.json({ version: 1, overrides: {} });
  if (path === '/api/fs/git-dirs') return Response.json({ repositories: [], complete: true });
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
  const composerSession = /^\/api\/session\/(ses_composer_\d+(?:_other)?)$/.exec(path)?.[1];
  if (composerSession) return Response.json({
    location,
    data: { ...session(composerSession, 'Composer session'), model: { providerID: 'provider', id: 'model' }, location: { directory: DIRECTORY } },
  });
  if (path === '/api/config' || path === '/api/config/mcp') return Response.json([]);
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
const { observeNativeKeyboardHeight } = await import('@/lib/hardwareKeyboard');
const dictationAudio = await import('@/lib/dictation/use-dictation-audio-source');
const { DictationStreamSender } = await import('@/lib/dictation/dictation-stream-sender');
const { useMessageQueueStore, getMessageQueueKey } = await import('@/stores/messageQueueStore');
const { isQueuedDelivered } = await import('@/stores/messageQueuePanels');
const { registerRuntimeAPIs } = await import('@/contexts/runtimeAPIRegistry');
const { useSessionGoalArmStore } = await import('@/stores/useSessionGoalArmStore');
const { createContextPart } = await import('@/lib/messages/contextParts');
const { readLinkedReferences } = await import('../composer/linkedReferenceDrafts');
const attachmentInput = await import('@/sync/input-store');
const { useAutoReviewStore } = await import('@/stores/useAutoReviewStore');
const { setOptimisticRefs } = await import('@/sync/session-actions');

const sdk = OpenCode.make({ baseUrl: 'https://sync.test', fetch: async (request) => responseFor(request) });
// SAFETY: Same minimal offline runtime as sibling composer integration tests.
const runtimeAPIs = {
  runtime: { platform: 'web', isDesktop: false, isVSCode: false },
  sourceControl: {},
  git: { checkIsGitRepository: async (_directory: string): Promise<boolean> => false },
} as RuntimeAPIs;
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

type ComposerOptions = { startDirectory: string | null; pinned?: boolean; column?: boolean; fullChat?: boolean };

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
    currentSessionId: options && !options.fullChat ? null : sessionId,
    currentSessionDirectory: DIRECTORY,
    newSessionDraft: {
      ...useSessionUIStore.getState().newSessionDraft,
      open: Boolean(options && !options.column && !options.fullChat), draftId: composerCount, target: 'project', parentID: null,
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
    const Surface = options?.fullChat ? (await import('../ChatContainer')).ChatContainer : ChatInput;
    await act(async () => root.render(
      <RuntimeAPIContext.Provider value={runtimeAPIs}><ThemeSystemProvider><I18nProvider>
        <SyncProvider sdk={sdk} directory={DIRECTORY}>
          <ChatColumnSessionContext.Provider value={options?.pinned || options?.column ? { sessionId, directory: DIRECTORY } : null}>
            <ChatColumnActionsContext.Provider value={{ pinned: Boolean(options?.pinned), openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} }}>
              <Surface />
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

for (const result of ['empty', 'failed', 'rejected'] as const) test(`first Send ownership: ${result} guest command returns to the captured No project draft`, async () => {
  const guests = await import('@/hooks/useGuestSurfaces');
  const commands = await import('@/lib/guests/run-command');
  const chat = await import('@/lib/chatDirectories');
  const previous = useSessionUIStore.getState();
  const config = useConfigStore.getState();
  const input = attachmentInput.useInputStore.getState();
  const directory = useDirectoryStore.getState();
  const selection = useSelectionStore.getState();
  const entries = [{ guestId: 'fixture', guestName: 'Fixture', command: { name: 'task' } }];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const run = spyOn(commands, 'runGuestCommand').mockImplementation(async () => {
    await gate;
    if (result === 'rejected') throw new Error('offline');
    return result === 'empty' ? { ok: true, item: null } : { ok: false, reason: 'unavailable' };
  });
  const mocks = [run, spyOn(guests, 'useGuestCommands').mockReturnValue(entries),
    spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/home', chatsRoot: '/chats' }),
    spyOn(opencodeClient, 'createDirectory').mockImplementation(async path => ({ success: true, path })),
    spyOn(chat, 'captureChatDirectoryCleanup').mockResolvedValue(async () => {}),
    spyOn(chat, 'deleteChatDirectory').mockResolvedValue(undefined),
  ];
  try {
    useConfigStore.setState({ activateDirectory: async () => {}, applyDefaultModelAgentSelection: () => {} });
    await withComposer(async ({ container, view }) => {
      const ui = useSessionUIStore.getState();
      const target = { projectId: chat.CHAT_DRAFT_PROJECT_ID, directoryOverride: null };
      const write = async (insert: string) => {
        await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert }, userEvent: 'input.type' }));
        await settle();
      };
      await act(async () => { ui.openNewSessionDraft({ target: 'chat' }); ui.setNewSessionDraftTarget(target); });
      await settle();
      const command = `/task ${result}`;
      await write(command);
      await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      await settle();
      expect(run).toHaveBeenCalledTimes(1);
      expect(view.state.doc.toString()).toBe('');
      await act(async () => ui.setNewSessionDraftTarget({ projectId: 'project', directoryOverride: DIRECTORY }));
      await settle();
      await write('');
      if (result === 'empty') await act(async () => release());
      await settle();
      expect(view.state.doc.toString()).toBe('');
      await act(async () => ui.setNewSessionDraftTarget(target));
      await settle();
      if (result !== 'empty') {
        await write('newer text');
        await act(async () => release());
        await settle();
      }
      expect(view.state.doc.toString()).toBe(result === 'empty' ? command : `newer text\n\n${command}`);
      expect(run).toHaveBeenCalledTimes(1);
    });
  } finally {
    release();
    for (const mock of mocks) mock.mockRestore();
    useSessionUIStore.setState(previous, true);
    attachmentInput.useInputStore.setState(input, true);
    useSelectionStore.setState(selection, true);
    useDirectoryStore.setState(directory, true);
    useConfigStore.setState(config, true);
  }
});


for (const command of [false, true]) for (const wait of ['prompt', 'folder'] as const) {
  test(`returning to No project during ${command ? 'magic' : 'ordinary'} ${wait} preparation keeps the unsent draft retryable`, async () => {
    const chat = await import('@/lib/chatDirectories');
    const { useSnippetsStore } = await import('@/stores/useSnippetsStore');
    const { heldVideoFixture } = await import('../composer/input/videoSubmission.test-utils');
    const metadata = await import('@/lib/video/metadata');
    const input = attachmentInput.useInputStore;
    const previous = useSessionUIStore.getState();
    const previousComments = useInlineCommentDraftStore.getState();
    const fixture = heldVideoFixture(null, []);
    const originalFetch = globalThis.fetch;
    const capture = chat.captureChatDirectoryCleanup;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let waiting = false;
    let armed = false;
    const pause = async (point: typeof wait) => {
      if (armed && wait === point && !waiting) { waiting = true; await gate; }
    };
    const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async args => {
      await args.beforeSend?.();
      return args.messageId ?? 'msg_sent';
    });
    const create = spyOn(opencodeClient, 'createSession').mockImplementation(async (params, directory) => ({
      ...session(params?.id ?? 'ses_test', 'Chat'), directory: directory ?? DIRECTORY,
    }));
    const mocks = [send, create,
      spyOn(opencodeClient, 'getSession').mockImplementation(async (id, directory) => ({ ...session(id, 'Chat'), directory: directory ?? DIRECTORY })),
      spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/home', chatsRoot: '/chats' }),
      spyOn(opencodeClient, 'createDirectory').mockImplementation(async path => ({ success: true, path })),
      spyOn(opencodeClient, 'getDirectoryAvailability').mockResolvedValue('available'),
      spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4, duration: 2 }),
      spyOn(chat, 'captureChatDirectoryCleanup').mockImplementation(async key => {
        const cleanup = await capture(key);
        await pause('folder');
        return cleanup;
      }),
      spyOn(useSnippetsStore.getState(), 'expandText').mockImplementation(async text => {
        if (!command && text.includes('Review A')) await pause('prompt');
        return text;
      }),
    ];
    globalThis.fetch = async (url, init) => {
      if (command && String(url).includes('/api/magic-prompts')) await pause('prompt');
      return originalFetch(url, init);
    };
    const model = () => useConfigStore.setState({ currentProviderId: 'provider', currentModelId: 'model', currentAgentName: 'coder',
      getModelMetadata: (providerId, id) => ({ providerId, id, modalities: { input: ['text', 'image'] } }),
      activateDirectory: async () => {}, applyDefaultModelAgentSelection: () => {},
    });
    const stop = useConfigStore.subscribe(s => { if (!s.currentProviderId || !s.currentModelId) model(); });
    try {
      await withComposer(async ({ container, view }) => {
        const submit = async () => {
          await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
          await settle();
        };
        const ui = useSessionUIStore.getState();
        const target = { projectId: chat.CHAT_DRAFT_PROJECT_ID, directoryOverride: null };
        await act(async () => { ui.openNewSessionDraft({ target: 'chat' }); ui.setNewSessionDraftTarget(target); model(); });
        await settle();
        const text = `${command ? '/plan-feature' : 'Review A'} [clip.mp4]`;
        await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: 'input.type' }));
        await settle();
        const first = await ui.prepareChatDraftDirectory();
        await settle();
        const file = new File(['clip'], 'clip.mp4', { type: 'video/mp4' });
        const address = input.getState().composerAddress;
        if (!address?.inline || !address.attachments) throw new Error('No Chat draft');
        const commentTarget = address.inline;
        await act(async () => {
          input.getState().setAttachedFiles([{ id: 'clip', file, filename: file.name, source: 'local', size: file.size,
            mimeType: file.type, dataUrl: '', saveOnSend: true }]);
          useInlineCommentDraftStore.getState().addDraft(commentTarget, { source: 'file', fileLabel: 'test.ts',
            startLine: 1, endLine: 1, language: 'ts', code: 'a()', text: 'original comment' });
          input.getState().setPendingSyntheticParts([{ text: 'original note', synthetic: true }]);
        });
        armed = true;
        await submit();
        expect(waiting).toBe(true);
        await act(async () => ui.setNewSessionDraftTarget({ projectId: 'project', directoryOverride: DIRECTORY }));
        await settle();
        await act(async () => { ui.setNewSessionDraftTarget(target); model(); });
        await settle();
        await act(async () => release());
        await settle();
        expect(send).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
        expect(view.state.doc.toString()).toBe(text);
        const returned = input.getState().composerAddress?.inline;
        if (!returned) throw new Error('No returning draft');
        expect(useInlineCommentDraftStore.getState().getDrafts(returned).map(c => c.text)).toEqual(['original comment']);
        expect(input.getState().getPendingSyntheticParts()?.map(p => p.text)).toEqual(['original note']);
        expect(input.getState().attachedFiles[0].file).toBe(file);
        const second = await ui.prepareChatDraftDirectory();
        expect(second).not.toBe(first);
        await settle();
        await submit();
        expect(fixture.write.mock.calls.map(([dir]) => dir)).toEqual([first, second]);
        expect(create).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledTimes(1);
        const message = send.mock.calls[0][0];
        expect(message.directory).toBe(second);
        expect(message.context?.filter(c => c.text.includes('original comment'))).toHaveLength(1);
        expect(message.context?.filter(c => c.text === 'original note')).toHaveLength(1);
      });
    } finally {
      release(); stop(); globalThis.fetch = originalFetch;
      for (const mock of mocks) mock.mockRestore();
      fixture.restore();
      useSessionUIStore.setState(previous, true);
      useInlineCommentDraftStore.setState(previousComments, true);
    }
  });
}

for (const fallback of [false, true]) test(`shell ${fallback ? 'auto-review queue' : 'Send'} ignores a recovered upload, other files and file mentions`, async () => {
  const originalFetch = globalThis.fetch;
  const reviewState = useAutoReviewStore.getState();
  const shell = spyOn(opencodeClient, 'shellSession').mockResolvedValue('msg_shell');
  const queue = spyOn(useMessageQueueStore.getState(), 'addToQueue').mockResolvedValue(undefined);
  const upload = spyOn(opencodeClient, 'writeOpenCodeTempFiles').mockImplementation(async (_, files) =>
    files.map(({ filename }) => ({ filename, path: `/saved/${filename}` })));
  const list = spyOn(opencodeClient, 'listLocalDirectory').mockRejectedValue(new Error('offline'));
  const requests: string[] = [];
  const clip = { id: 'clip', filename: 'clip.mp4', file: new File(['clip'], 'clip.mp4', { type: 'video/mp4' }),
    size: 4, mimeType: 'video/mp4', saveOnSend: true, source: 'local' as const, dataUrl: '',
    };
  const note = { id: 'note', filename: 'note.txt', file: new File(['note'], 'note.txt'), size: 4,
    source: 'local' as const, mimeType: 'text/plain', dataUrl: 'data:text/plain;base64,bm90ZQ==' };
  try {
    await withComposer(async ({ sessionId, container, view, key }) => {
      if (fallback) await act(async () => useAutoReviewStore.setState({ runs: { [`\n${sessionId}`]: {
        originalSessionID: sessionId, reviewSessionID: 'ses_fixture', directory: DIRECTORY, status: 'running',
        step: 'implement', round: 1, maxRounds: 2, startedAt: 1, updatedAt: 1,
      } } }));
      await act(async () => {
        attachmentInput.useInputStore.getState().setAttachedFiles([clip, note]);
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '[clip.mp4] [note.txt]' }, selection: { anchor: 0 } });
      });
      expect(container.querySelector('button[aria-label="Upload on Send: clip.mp4"]')).toBeNull();
      expect(attachmentInput.useInputStore.getState().attachedFiles[0]?.saveOnSend).toBe(true);
      await act(async () => view.dispatch({ selection: { anchor: 0 } }));
      await key('!');
      await act(async () => view.dispatch({ changes: { from: 0, insert: 'echo @shot.png @src/file.txt ' }, userEvent: 'input.type' }));
      const command = view.state.doc.toString();
      const listings = list.mock.calls.length;
      globalThis.fetch = async (input, init) => {
        const url = String(input);
        if (url.includes('/api/fs/raw')) requests.push(url);
        return originalFetch(input, init);
      };
      await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      await settle();
      expect({ writes: upload.mock.calls.length, listings: list.mock.calls.length - listings, requests }).toEqual({ writes: 0, listings: 0, requests: [] });
      expect(shell.mock.calls.length).toBe(fallback ? 0 : 1);
      expect(queue.mock.calls.length).toBe(fallback ? 1 : 0);
      if (fallback) {
        const payload = queue.mock.calls[0][1];
        expect(payload.content).toBe(command);
        expect(payload.text).toBe(command);
        expect(payload.attachments).toBeUndefined();
        expect(payload.context).toBeUndefined();
      } else expect(shell.mock.calls[0][0]).toEqual({ command, sessionId, runtimeKey: getRuntimeKey(), directory: DIRECTORY });
      expect(attachmentInput.useInputStore.getState().attachedFiles).toEqual([]);
    });
  } finally {
    globalThis.fetch = originalFetch;
    useAutoReviewStore.setState(reviewState, true);
    for (const spy of [shell, queue, upload, list]) spy.mockRestore();
  }
});

for (const action of ['Send', 'Queue']) for (const pause of ['listing', 'listing and switch back', 'first image', 'conversion']) {
  test(`${action} stops reading image mentions after entering shell during ${pause} until explicit retry`, async () => {
    const originalFetch = globalThis.fetch;
    const { followUpBehavior } = useMessageQueueStore.getState();
    const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
    const shell = spyOn(opencodeClient, 'shellSession').mockResolvedValue('msg_shell');
    const add = spyOn(useMessageQueueStore.getState(), 'addToQueue').mockResolvedValue(undefined);
    const write = spyOn(opencodeClient, 'writeOpenCodeTempFiles').mockResolvedValue([]);
    const entries = ['shot.png', 'other.png'].map(name => ({ name, path: `${DIRECTORY}/${name}`, isFile: true, isDirectory: false }));
    const list = spyOn(opencodeClient, 'listLocalDirectory').mockResolvedValue(entries);
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const prepare = spyOn(attachmentInput, 'prepareLocalAttachments').mockImplementation(async file => {
      if (pause === 'conversion') await wait;
      return [{ id: file.name, file, filename: file.name, mimeType: 'image/png', size: file.size,
        dataUrl: 'data:image/png;base64,c2hvdA==', source: 'local' }];
    });
    const reads: string[] = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost/');
      if (url.pathname !== '/api/fs/raw') return originalFetch(input, init);
      reads.push(url.searchParams.get('path') ?? '');
      if (pause === 'first image') await wait;
      return new Response('image bytes');
    };
    try {
      await withComposer(async ({ sessionId, view, type, key }) => {
        if (action === 'Queue') await act(async () => {
          useMessageQueueStore.setState({ followUpBehavior: 'queue' });
          getSyncChildStores().ensureChild(DIRECTORY, { bootstrap: false }).setState({ session_status: { [sessionId]: { type: 'busy' } } });
        });
        const prompt = 'inspect @shot.png @other.png ';
        await type(prompt);
        const listings = list.mock.calls.length;
        if (pause.startsWith('listing')) list.mockImplementationOnce(async () => { await wait; return entries; });
        await key('Enter');
        expect(list.mock.calls.length).toBe(listings + 1);
        expect(reads).toEqual(pause.startsWith('listing') ? [] : [entries[0].path]);
        expect(prepare.mock.calls.length).toBe(pause === 'conversion' ? 1 : 0);
        const before = { reads: [...reads], prepared: prepare.mock.calls.length };
        await act(async () => view.dispatch({ selection: { anchor: 0 } }));
        await key('!');
        if (pause === 'listing and switch back') await key('Escape');
        await act(async () => release());
        await settle();
        expect({ reads, prepared: prepare.mock.calls.length }).toEqual(before);
        expect([write, shell, send, add].map(spy => spy.mock.calls.length)).toEqual([0, 0, 0, 0]);
        expect(view.state.doc.toString()).toBe(prompt);
        if (pause !== 'listing and switch back') await key('Escape');
        await key('Enter');
        expect(reads.slice(before.reads.length)).toEqual(entries.map(entry => entry.path));
        expect([write, shell, send, add].map(spy => spy.mock.calls.length)).toEqual(action === 'Queue' ? [0, 0, 0, 1] : [0, 0, 1, 0]);
      });
    } finally {
      release();
      globalThis.fetch = originalFetch;
      useMessageQueueStore.setState({ followUpBehavior });
      for (const spy of [send, shell, add, write, list, prepare]) spy.mockRestore();
    }
  });
}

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

test('in VS Code, queued Send always delivers a prompt, including beside a shell draft; failed Send and Edit mark nothing', async () => {
  registerRuntimeAPIs({ ...runtimeAPIs, runtime: { ...runtimeAPIs.runtime, isVSCode: true } });
  const locks = Object.getOwnPropertyDescriptor(browser.navigator, 'locks');
  let lockFails = false;
  Object.defineProperty(browser.navigator, 'locks', { configurable: true, value: {
    query: async () => ({ held: [], pending: [] }),
    request: async <T,>(_name: string, run: () => T) => {
      if (lockFails) throw new Error('lock refused');
      return run();
    },
  } });
  const row = (id: string) => ({ id, content: id, text: id, createdAt: 1, sendConfig: { providerID: 'provider', modelID: 'model' } });
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend');
  const shell = spyOn(opencodeClient, 'shellSession').mockResolvedValue('msg_shell');
  try {
    await withComposer(async ({ sessionId, container, view, key: pressKey }) => {
      const key = getMessageQueueKey({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId });
      const press = async (queued: ReturnType<typeof row>, action: 'send' | 'edit') => {
        take.mockResolvedValueOnce([queued]);
        await act(async () => useMessageQueueStore.setState({ queuedMessages: { [key]: [queued] } }));
        const group = container.querySelector('[role="group"][aria-label="Queued messages"]');
        const button = Array.from(group?.querySelectorAll('button') ?? []).find((candidate) => candidate.textContent?.trim() === action);
        await act(async () => button?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
        await settle();
      };
      await press(row('queued-confirmed'), 'send');
      send.mockRejectedValueOnce(new Error('session.prompt failed: unexpected status'));
      await press(row('queued-rejected'), 'send');
      await press(row('queued-edited'), 'edit');
      expect(['queued-confirmed', 'queued-rejected', 'queued-edited'].map(isQueuedDelivered)).toEqual([true, false, false]);

      await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } }));
      await pressKey('!');
      await act(async () => view.dispatch(view.state.replaceSelection('keep my shell draft')));
      await press(row('queued-shell'), 'send');
      expect(view.state.doc.toString()).toBe('keep my shell draft');
      expect(shell.mock.calls).toHaveLength(0);
      expect(send.mock.calls.at(-1)?.[0].text).toBe('queued-shell');
      expect(isQueuedDelivered('queued-shell')).toBe(true);
      await pressKey('Escape');

      await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } }));
      lockFails = true;
      await press(row('queued-unmarked'), 'send');

      expect(send.mock.calls.length).toBe(4);
      expect([isQueuedDelivered('queued-unmarked'), view.state.doc.toString()]).toEqual([false, '']);
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    localStorage.removeItem('openchamber.queuedDeliveries.v1');
    if (locks) Object.defineProperty(browser.navigator, 'locks', locks);
    else Reflect.deleteProperty(browser.navigator, 'locks');
    registerRuntimeAPIs(null);
    shell.mockRestore();
    take.mockRestore();
    send.mockRestore();
  }
});

for (const prompt of ['review [notes.txt]', '/debug [notes.txt]']) {
  for (const leave of ['Escape', 'switch session']) test(`rejected ${prompt} waits for ${leave} before restoring text and files beside a shell command`, async () => {
    let fail!: (error: Error) => void;
    const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    const shell = spyOn(opencodeClient, 'shellSession').mockResolvedValue('msg_shell');
    const notes = {
      id: 'note', file: new File(['notes'], 'notes.txt', { type: 'text/plain' }), filename: 'notes.txt',
      mimeType: 'text/plain', size: 5, source: 'local' as const, dataUrl: 'data:text/plain;base64,bm90ZXM=',
    };
    try {
      await withComposer(async ({ sessionId, view, type, key }) => {
        const identity = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
        await type(prompt);
        await act(async () => attachmentInput.useInputStore.getState().setAttachedFiles([notes]));
        await key('Enter');
        expect(send).toHaveBeenCalledTimes(1);
        if (prompt.startsWith('/debug')) expect(send.mock.calls[0][0].text).not.toContain('/debug');
        expect(view.state.doc.toString()).toBe('');
        await key('!');
        await type('pwd');
        await act(async () => fail(new Error('prompt rejected')));
        await settle();
        expect(view.state.doc.toString()).toBe('pwd');
        expect(attachmentInput.useInputStore.getState().attachedFiles).toEqual([]);
        await type(' -P');
        if (leave === 'Escape') await key('Escape');
        else {
          await act(async () => useSessionUIStore.setState({ currentSessionId: `${sessionId}_other` }));
          await settle();
          expect(view.state.doc.toString()).toBe('');
          expect(attachmentInput.useInputStore.getState().attachedFiles).toEqual([]);
          expect(readChatDraft(identity).text).toBe(`pwd -P\n\n${prompt}`);
          await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
          await settle();
        }
        expect(view.state.doc.toString()).toBe(`pwd -P\n\n${prompt}`);
        expect(attachmentInput.useInputStore.getState().attachedFiles.map(file => file.id)).toEqual(['note']);
        expect(send).toHaveBeenCalledTimes(1);
        expect(shell).not.toHaveBeenCalled();
      });
    } finally {
      send.mockRestore();
      shell.mockRestore();
    }
  });
}

test('a rejected queued prompt waits for shell mode to end before restoring its text and file', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockRejectedValue(new Error('session.prompt failed: unexpected status'));
  const shell = spyOn(opencodeClient, 'shellSession').mockResolvedValue('msg_shell');
  const notes = {
    id: 'queued-note', file: new File(['notes'], 'notes.txt', { type: 'text/plain' }), filename: 'notes.txt',
    mimeType: 'text/plain', size: 5, source: 'local' as const, dataUrl: 'data:text/plain;base64,bm90ZXM=',
  };
  const queued = { id: 'queued-retry', content: 'review [notes.txt]', text: 'review [notes.txt]', createdAt: 1,
    attachments: [notes], sendConfig: { providerID: 'provider', modelID: 'model' } };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  try {
    await withComposer(async ({ sessionId, container, view, key }) => {
      await key('!');
      await act(async () => view.dispatch(view.state.replaceSelection('live shell draft')));
      const queueKey = getMessageQueueKey({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId });
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [queueKey]: [queued] } }));
      await clickQueuedSend(container);
      expect(send.mock.calls).toHaveLength(1);
      expect(shell.mock.calls).toHaveLength(0);
      expect(view.state.doc.toString()).toBe('live shell draft');
      expect(attachmentInput.useInputStore.getState().attachedFiles).toEqual([]);
      await key('Escape');
      expect(view.state.doc.toString()).toBe('live shell draft\n\nreview [notes.txt]');
      expect(attachmentInput.useInputStore.getState().attachedFiles.map(file => file.filename)).toEqual(['notes.txt']);
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    take.mockRestore();
    shell.mockRestore();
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
      await act(async () => view.dispatch(view.state.replaceSelection('please review')));
      expect(view.state.doc.toString()).toBe('queued follow up [notes.txt] https://example.test/issues/12 please review');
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

const expandPhoneComposer = async (container: HTMLElement) => {
  await act(async () => container.querySelector<HTMLButtonElement>('[data-composer-morph-prompt]')!.click());
  await settle();
};

const withPhoneComposer = async (run: (composer: Composer) => Promise<void>, { expanded = true } = {}) => {
  // SAFETY: the shell reads window.Capacitor to tell the native app from a browser page, as the iOS shell provides it.
  const host = window as typeof window & { Capacitor?: unknown };
  const isMobile = useUIStore.getState().isMobile;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  browser.happyDOM.setViewport({ width: 390, height: 844 });
  try {
    await withComposer(async (composer) => {
      const { container } = composer;
      useUIStore.setState({ isMobile: true });
      host.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
      observeNativeKeyboardHeight(336);
      document.documentElement.classList.add('oc-keyboard-open');
      await settle();
      if (expanded) await expandPhoneComposer(container);
      await run(composer);
    });
  } finally {
    useUIStore.setState({ isMobile });
    document.documentElement.classList.remove('oc-keyboard-open');
    browser.happyDOM.setViewport(viewport);
    Reflect.deleteProperty(host, 'Capacitor');
  }
};

const hideNativeKeyboard = () => window.dispatchEvent(new CustomEvent('oc:keyboard-intent', { detail: { open: false } }));

const composeOnPhone = async (container: HTMLElement) => {
  const content = container.querySelector<HTMLElement>('.cm-content')!;
  const view = EditorView.findFromDOM(content)!;
  const ime = compose(content);
  await ime.start();
  await ime.write('世');
  await settle();
  return () => {
    content.blur();
    content.dispatchEvent(new FocusEvent('blur'));
    holdDomReadForAFrame(view);
    content.querySelector('.cm-line')!.textContent = '世界';
    content.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: '世界' }));
    content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '世界' }));
    expect(view.state.doc.toString()).toBe('世');
  };
};

const tapSendOnPhone = (setup: (sessionId: string) => Promise<void>, check: (container: HTMLElement) => void) =>
  withPhoneComposer(async ({ container, sessionId }) => {
    await setup(sessionId);
    await settle();
    const commitInput = await composeOnPhone(container);
    await act(async () => {
      commitInput();
      container.querySelector<HTMLButtonElement>('button[aria-label="Send message"], button[aria-label="Queue message"]')!.click();
      hideNativeKeyboard();
    });
    await settle();
    check(container);
  });

const expectComposerCollapsedToPill = (container: HTMLElement) => {
  expect(container.querySelector('.cm-content')).toBeNull();
  expect(container.querySelector('[data-composer-morph-prompt]')).not.toBeNull();
};

test('on a phone, a Send tap that commits an input method sends once the editor has read it, then the composer collapses', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  try {
    await tapSendOnPhone(async () => {}, (container) => {
      expect(send.mock.calls.length).toBe(1);
      expect(send.mock.calls[0]?.[0].text).toBe('世界');
      expectComposerCollapsedToPill(container);
    });
  } finally {
    send.mockRestore();
  }
});

test('on a phone, a Send tap that queues a follow-up while an input method commits queues it once the editor has read it', async () => {
  const queued: string[] = [];
  const add = spyOn(useMessageQueueStore.getState(), 'addToQueue').mockImplementation(async (_target, message) => { queued.push(message.content); });
  const { followUpBehavior } = useMessageQueueStore.getState();
  try {
    await tapSendOnPhone(async (sessionId) => {
      useMessageQueueStore.setState({ followUpBehavior: 'queue' });
      getSyncChildStores().ensureChild(DIRECTORY, { bootstrap: false }).setState({ session_status: { [sessionId]: { type: 'busy' } } });
    }, (container) => {
      expect(queued).toEqual(['世界']);
      expectComposerCollapsedToPill(container);
    });
  } finally {
    await act(async () => useMessageQueueStore.setState({ followUpBehavior }));
    add.mockRestore();
  }
});

const finishTurnWithCommandRunning = async (sessionId: string, agent?: string) => {
  const { applyBackgroundShellEvents } = await import('@/sync/background-shells');
  const finished = session(sessionId, 'Finished chat');
  await act(async () => {
    getSyncChildStores().ensureChild(DIRECTORY, { bootstrap: false }).setState({
      session: [{ ...finished, agent, time: { ...finished.time, idle: 2 } }], session_status: { [sessionId]: { type: 'idle' } },
    });
    applyBackgroundShellEvents(DIRECTORY, [
      { type: 'shell.started', properties: { shell: { id: `sh_${sessionId}`, sessionID: sessionId, command: 'bun run dev', file: '/tmp/x', startedAt: 1 } } },
      { type: 'message.tool.transition', properties: {
        sessionID: sessionId, messageID: 'msg_1', partID: 'call_1',
        transition: { kind: 'success', output: '', metadata: { status: 'running', shellID: `sh_${sessionId}` }, executed: true, end: 1 },
      } },
    ]);
  });
  await settle();
};

const withFinishedPhoneChat = async (agent: string | undefined, run: (composer: Composer) => Promise<void>, setup?: () => void) => {
  const { resetBackgroundShells } = await import('@/sync/background-shells');
  const { agentsLoaded, currentAgentName } = useConfigStore.getState();
  let shown = '';
  try {
    await withPhoneComposer(async (composer) => {
      shown = composer.sessionId;
      if (setup) await act(async () => setup());
      await finishTurnWithCommandRunning(composer.sessionId, agent);
      await run(composer);
    }, { expanded: false });
  } finally {
    await act(async () => observeNativeKeyboardHeight(0));
    useSelectionStore.getState().clearSessionSelections(shown);
    useConfigStore.setState({ agentsLoaded, currentAgentName });
    resetBackgroundShells();
  }
};

const activityKinds = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-activity-part]'), (part) => part.getAttribute('data-activity-part'));
const modelLineShows = (container: HTMLElement) => Boolean(container.querySelector('[data-composer-box] [title="Model"]'));
const collapsePhoneComposer = async (container: HTMLElement) => {
  await act(async () => {
    container.querySelector<HTMLElement>('.cm-content')!.blur();
    hideNativeKeyboard();
  });
  await settle();
  expectComposerCollapsedToPill(container);
};

test('on a phone, a finished chat rests on one line with its command in the activity pill, and an open composer or a waiting draft shows the model line', async () => {
  await withFinishedPhoneChat(undefined, async ({ container }) => {
    expect(activityKinds(container)).toEqual(['jobs']);
    expect(modelLineShows(container)).toBe(false);

    await expandPhoneComposer(container);
    expect(activityKinds(container)).toEqual(['jobs']);
    expect(modelLineShows(container)).toBe(true);
    const content = container.querySelector<HTMLElement>('.cm-content')!;
    await act(async () => EditorView.findFromDOM(content)!.dispatch({ changes: { from: 0, insert: 'hello' }, userEvent: 'input.type' }));
    await collapsePhoneComposer(container);
    expect(modelLineShows(container)).toBe(true);
  });
});

const primaryAgents = ['build', 'plan'].map((name) => ({
  id: name, name, displayName: '', mode: 'primary' as const, hidden: false, permissions: [], request: { settings: {}, headers: {}, body: {} },
}));

test('on a phone, an unsent agent pick is named in the closed composer and adds nothing to the activity pill', async () => {
  const selections = useSelectionStore.getState();
  await withFinishedPhoneChat('build', async ({ container, sessionId }) => {
    const box = () => container.querySelector('[data-composer-box]')?.textContent;
    await act(async () => selections.followSessionAgent(sessionId, 'build'));
    await settle();
    expect(modelLineShows(container)).toBe(false);

    await act(async () => selections.pickSessionAgent(sessionId, 'plan'));
    await settle();
    expectComposerCollapsedToPill(container);
    expect(box()).toContain('Plan');
    expect(activityKinds(container)).toEqual(['jobs']);
    expect(container.textContent).not.toContain('Next message goes to');

  }, () => useConfigStore.setState({ agents: primaryAgents, currentAgentName: 'build' }));
});

test('on a phone, a chat whose next message goes to another agent without a pick keeps the model line', async () => {
  const selections = useSelectionStore.getState();
  await withFinishedPhoneChat('retired', async ({ container, sessionId }) => {
    await act(async () => selections.followSessionAgent(sessionId, 'retired'));
    await act(async () => selections.saveSessionAgentSelection(sessionId, 'build'));
    await settle();
    expect(container.querySelector('[data-composer-box]')?.textContent).toContain('Build');
    expect(activityKinds(container)).toEqual(['jobs']);
  }, () => useConfigStore.setState({ agents: primaryAgents, agentsLoaded: true, currentAgentName: 'build' }));
});

for (const { device, closed, attach } of [
  { device: 'the closed composer of a tablet', closed: true, attach: () => browser.happyDOM.setViewport({ width: 1024, height: 1366 }) },
  { device: 'a phone with a hardware keyboard', closed: false, attach: () => observeNativeKeyboardHeight(50) },
]) {
  test(`${device} keeps the model line of a finished chat, so an agent pick needs no row there either`, async () => {
    const selections = useSelectionStore.getState();
    await withFinishedPhoneChat('build', async ({ container, sessionId }) => {
      expect(container.querySelector('[data-mobile-composer-pill]') !== null).toBe(closed);
      expect(modelLineShows(container)).toBe(true);
      await act(async () => selections.pickSessionAgent(sessionId, 'plan'));
      await settle();
      expect(container.querySelector('[data-composer-box]')?.textContent).toContain('Plan');
      expect(activityKinds(container)).toEqual(['jobs']);
    }, () => {
      useConfigStore.setState({ agents: primaryAgents, currentAgentName: 'build' });
      attach();
    });
  });
}

test('voice stays with the original session and waits for actual microphone input', async () => {
  const { rememberConversation, prefersConversation, useConversationOwner } = await import('@/lib/voice/conversation');
  const worker = globalThis.Worker;
  const context = globalThis.AudioContext;
  let emit!: (data: unknown) => void;
  Object.assign(globalThis, {
    Worker: class {
      onmessage?: (event: { data: unknown }) => void;
      constructor() { emit = data => this.onmessage?.({ data }); }
      postMessage(message: unknown) { if (message === 'finish') emit('finished'); }
      terminate() {}
    },
    AudioContext: class { async resume() {} async close() {} },
  });
  const preferred = prefersConversation();
  const { dictationClient } = await import('@/lib/dictation/dictation-client');
  const restart = spyOn(dictationClient, 'startDictationStream').mockResolvedValue({ ackSeq: -1 });
  const transcript = spyOn(DictationStreamSender.prototype, 'finish').mockResolvedValue({ dictationId: 'test', text: 'spoken' });
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  const { dictationEnabled, sttLocalModel, sttProvider } = useConfigStore.getState();
  const supported = spyOn(dictationAudio, 'isDictationCaptureSupported');
  supported.mockReturnValue(true);
  const capture = spyOn(dictationAudio, 'useDictationAudioSource');
  capture.mockReturnValue({
    start: async () => true, stop: async () => {}, detachStream: () => undefined, subscribeLevel: () => () => {},
  });
  rememberConversation(true);
  useConfigStore.setState({ dictationEnabled: true, sttLocalModel: '', sttProvider: 'local' });
  try {
    await withComposer(async ({ sessionId, container }) => {
      const store = getSyncChildStores().ensureChild(DIRECTORY, { bootstrap: false });
      await act(async () => {
        store.setState({ session: [session(sessionId, 'Composer session')], sessionTotal: 1 });
        useSelectionStore.getState().pickSessionModel(sessionId, 'provider', 'model');
      });
      const form = container.querySelector('form')!;
      await act(async () => window.dispatchEvent(new CustomEvent('openchamber:dictation-toggle', { detail: { composer: form, startOnly: true } })));
      const owner = () => useConversationOwner.getState().owner;
      expect(owner()?.target.sessionId).toBe(sessionId);
      await act(async () => emit('ready'));
      expect(container.textContent).toContain('Starting');
      const frame = (probability: number) => emit({ frame: new Int16Array(512), probability });
      await act(async () => frame(0));
      expect(container.textContent).toContain('Listening');
      const other = `${sessionId}_other`;
      await act(async () => useSessionUIStore.setState({ currentSessionId: other }));
      // The column holds the previous timeline for 400 ms while the new chat loads.
      await settle();
      await settle();
      expect(owner()?.target.sessionId).toBe(sessionId);
      const transfer = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Talk here');
      expect(transfer?.disabled).toBe(false);
      expect(transfer?.closest('.oc-dictation-overlay')).toBeTruthy();
      const destination = transfer?.previousElementSibling;
      expect(destination?.textContent).toBe('Session:Composer session');
      expect(destination?.getAttribute('aria-label')).toBe('Open session: Composer session');
      await act(async () => { frame(1); frame(1); frame(1); });
      expect(transfer?.disabled).toBe(true);
      await act(async () => {
        useConfigStore.setState({ currentModelId: 'other-model' });
        for (let i = 0; i < 94; i++) frame(0);
      });
      await settle();
      expect(send.mock.calls.map(([request]) => [request.id, request.directory, request.model?.id])).toEqual([[sessionId, DIRECTORY, 'model']]);
      expect(restart.mock.calls[0][2].localVocabulary).toBe('');
      expect(useSessionUIStore.getState().currentSessionId).toBe(other);
      const { browserVoiceService } = await import('@/lib/voice/browserVoiceService');
      const spoken: string[] = [];
      let finish: (() => void) | undefined;
      const speech = spyOn(browserVoiceService, 'speakText').mockImplementation(async (text, _language, end) => {
        spoken.push(text);
        finish = end;
      });
      const voices = spyOn(browserVoiceService, 'waitForVoices').mockResolvedValue([]);
      const resume = spyOn(browserVoiceService, 'resumeAudioContext').mockResolvedValue(undefined);
      const provider = useConfigStore.getState().voiceProvider;
      try {
        await act(async () => useConfigStore.setState({ voiceProvider: 'browser' }));
        const message = (id: string, text: string, finish: 'tool-calls' | 'stop') => ({
          info: { id, sessionID: sessionId, role: 'assistant' as const, time: { created: 10, completed: 20 }, finish,
            agent: 'build', providerID: 'provider', modelID: 'model' },
          parts: [{ id: `${id}:text:0`, type: 'text' as const, sessionID: sessionId, messageID: id, text }],
        });
        const updates = [message('voice-progress', 'Checking the change.', 'tool-calls'),
          message('voice-next', 'Running tests.', 'tool-calls'), message('voice-final', 'Done.', 'stop')];
        await act(async () => store.setState(state => ({
          message: { ...state.message, [sessionId]: [...state.message[sessionId] ?? [], ...updates.map(entry => entry.info)] },
          part: { ...state.part, ...Object.fromEntries(updates.map(entry => [entry.info.id, entry.parts])) },
        })));
        await settle();
        expect(spoken).toEqual(['Checking the change.']);
        await act(async () => finish?.());
        await settle();
        expect(spoken).toEqual(['Checking the change.', 'Running tests.']);
        await act(async () => { frame(1); frame(1); frame(1); });
        await act(async () => finish?.());
        await settle();
        expect(spoken).toEqual(['Checking the change.', 'Running tests.']);
        await act(async () => { for (let i = 0; i < 94; i++) frame(0); });
        await settle();
        expect(restart.mock.calls.at(-1)?.[2].localVocabulary).toBe('tests running');
        await act(async () => store.setState({ permission: { [sessionId]: [{
          id: 'permission', sessionID: sessionId, action: 'bash', resources: ['sensitive-command'],
        }] } }));
        await settle();
        expect(spoken.at(-1)).toContain('Run a command');
        expect(spoken.at(-1)).not.toContain('sensitive-command');
        expect(container.textContent).toContain('Paused');
        await act(async () => store.setState({ permission: {}, form: { [sessionId]: [{
          id: 'question', sessionID: sessionId, title: 'Choose a color', fields: [{
            key: 'color', type: 'string', options: [{ label: 'Red', value: 'internal-value' }, { label: 'Blue', value: 'blue' }],
          }],
        }] } }));
        await settle();
        expect(spoken.at(-1)).toContain('Choose a color');
        expect(spoken.at(-1)).toContain('Blue');
        expect(spoken.at(-1)).not.toContain('internal-value');
        await act(async () => store.setState({ form: {} }));
      } finally {
        resume.mockRestore();
        voices.mockRestore();
        speech.mockRestore();
        await act(async () => useConfigStore.setState({ voiceProvider: provider }));
      }
      await act(async () => owner()?.pause());
      await act(async () => transfer?.click());
      expect(owner()?.target.sessionId).toBe(other);
      expect(container.textContent).toContain('Paused');
      await act(async () => owner()?.resume());
      await act(async () => { frame(1); frame(1); frame(1); });
      const end = container.querySelector<HTMLButtonElement>('button[aria-label="End"]')!;
      const sentBeforeEnd = send.mock.calls.length;
      await act(async () => end.click());
      await settle();
      expect(container.querySelector('.cm-content')?.textContent).toContain('spoken');
      expect(send.mock.calls.length).toBe(sentBeforeEnd);
      expect(owner()).toBeNull();
      expect(prefersConversation()).toBe(true);
      const start = async () => {
        await act(async () => window.dispatchEvent(new CustomEvent('openchamber:dictation-toggle', { detail: { composer: form, startOnly: true } })));
        await act(async () => { frame(1); frame(1); frame(1); });
      };
      await start();
      let resolveTranscript!: (result: { dictationId: string; text: string }) => void;
      transcript.mockImplementationOnce(() => new Promise(resolve => { resolveTranscript = resolve; }));
      await act(async () => { for (let i = 0; i < 94; i++) frame(0); });
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="End"]')!.click());
      await act(async () => resolveTranscript({ dictationId: 'test', text: 'last words' }));
      await settle();
      expect(readChatDraft({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId: other }).text).toBe('spoken\n\nlast words');
      expect(container.querySelector('.cm-content')?.textContent).not.toContain('last words');
      expect(send.mock.calls.length).toBe(sentBeforeEnd);
      await start();
      transcript.mockRejectedValueOnce(new Error('offline'));
      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="End"]')!.click());
      transcript.mockResolvedValueOnce({ dictationId: 'test', text: '' });
      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Retry transcription"]')!.click());
      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Retry transcription"]')!.click());
      await settle();
      expect(container.querySelector('.cm-content')?.textContent).toContain('spoken');
      expect(owner()).toBeNull();
      expect(send.mock.calls.length).toBe(sentBeforeEnd);
    }, { fullChat: true, startDirectory: null });
  } finally {
    rememberConversation(preferred);
    send.mockRestore();
    transcript.mockRestore();
    restart.mockRestore();
    useConfigStore.setState({ dictationEnabled, sttLocalModel, sttProvider });
    supported.mockRestore();
    capture.mockRestore();
    Object.assign(globalThis, { Worker: worker, AudioContext: context });
  }
});

const withPhoneDictation = async (run: (composer: Composer, finishAudioStop: () => void) => Promise<void>) => {
  const { dictationEnabled } = useConfigStore.getState();
  let finishAudioStop!: () => void;
  const audioStop = new Promise<void>((resolve) => { finishAudioStop = resolve; });
  const audio = {
    start: async () => true,
    detachStream: () => undefined,
    stop: () => audioStop,
    subscribeLevel: () => () => {},
  };
  const capture = spyOn(dictationAudio, 'useDictationAudioSource');
  capture.mockReturnValue(audio);
  const supported = spyOn(dictationAudio, 'isDictationCaptureSupported');
  supported.mockReturnValue(true);
  const restart = spyOn(DictationStreamSender.prototype, 'restartStream').mockResolvedValue(undefined);
  const sequence = spyOn(DictationStreamSender.prototype, 'getFinalSeq');
  sequence.mockReturnValue(0);
  const transcript = spyOn(DictationStreamSender.prototype, 'finish').mockResolvedValue({ dictationId: 'test', text: 'dictated' });
  useConfigStore.setState({ dictationEnabled: true });
  try {
    await withPhoneComposer(async (composer) => {
      const form = composer.container.querySelector('form')!;
      try {
        await act(async () => window.dispatchEvent(new CustomEvent('openchamber:dictation-toggle', { detail: { composer: form, startOnly: true } })));
        await run(composer, finishAudioStop);
      } finally {
        await act(async () => finishAudioStop());
      }
    });
  } finally {
    useConfigStore.setState({ dictationEnabled });
    transcript.mockRestore();
    sequence.mockRestore();
    restart.mockRestore();
    supported.mockRestore();
    capture.mockRestore();
  }
};

test('two mobile Insert and send taps while audio stops send one transcript and let the composer collapse', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  try {
    await withPhoneDictation(async ({ container }, finishAudioStop) => {
      const content = container.querySelector<HTMLElement>('.cm-content')!;
      const confirm = container.querySelector<HTMLButtonElement>('button[aria-label="Insert and send"]')!;
      await act(async () => {
        confirm.click();
        confirm.click();
        content.blur();
        content.dispatchEvent(new FocusEvent('blur'));
        hideNativeKeyboard();
      });
      expect(send).not.toHaveBeenCalled();
      expect(container.querySelector('.cm-content')).toBe(content);
      await act(async () => finishAudioStop());
      await settle();
      expect({
        sends: send.mock.calls.length,
        text: send.mock.calls[0]?.[0].text,
        editorClosed: container.querySelector('.cm-content') === null,
        pillVisible: container.querySelector('[data-composer-morph-prompt]') !== null,
      }).toEqual({ sends: 1, text: 'dictated ', editorClosed: true, pillVisible: true });
    });
  } finally {
    send.mockRestore();
  }
});

test('mobile dictation cleanup leaves an ordinary Send holding the editor until it reads the committed text', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  try {
    await withPhoneDictation(async ({ container }) => {
      const discard = container.querySelector<HTMLButtonElement>('button[aria-label="Discard dictation"]')!;
      const commitInput = await composeOnPhone(container);
      await act(async () => {
        commitInput();
        container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        discard.click();
      });
      expect(container.querySelector('button[aria-label="Discard dictation"]')).toBeNull();
      expect(send).not.toHaveBeenCalled();
      await act(async () => hideNativeKeyboard());
      expect(container.querySelector('.cm-content')).not.toBeNull();
      await settle();
      expect(send.mock.calls.map(([message]) => message.text)).toEqual(['世界']);
      expectComposerCollapsedToPill(container);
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

const hiddenContext = () => attachmentInput.useInputStore.getState().getPendingSyntheticParts(null)?.map(({ text }) => text) ?? null;

test('a send that fails after a session switch gives its hidden context back to its own draft only', async () => {
  let fail!: (error: Error) => void;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  try {
    await withComposer(async ({ sessionId, view, type, key }) => {
      await act(async () => attachmentInput.useInputStore.getState().setPendingSyntheticParts([{ text: 'conflict details', synthetic: true }]));
      await type('Resolve the conflicts');
      await key('Enter');
      expect(send.mock.calls.length).toBe(1);
      expect(hiddenContext()).toBeNull();
      await act(async () => useSessionUIStore.setState({ currentSessionId: `${sessionId}_other` }));
      await settle();
      await act(async () => fail(new Error('session.prompt failed: unexpected status')));
      await settle();
      expect(hiddenContext()).toBeNull();
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      expect(view.state.doc.toString()).toBe('Resolve the conflicts');
      expect(hiddenContext()).toEqual(['conflict details']);
    });
  } finally {
    attachmentInput.useInputStore.getState().setPendingSyntheticParts(null);
    send.mockRestore();
  }
});

const conflictParts = () => [{ text: 'conflict details', synthetic: true }, { text: 'conflict payload', synthetic: true }];

test('a failed send keeps its hidden context with its draft: another session sends none of it, the retry sends it once', async () => {
  const send = spyOn(opencodeClient, 'sendMessage')
    .mockImplementationOnce(async () => { throw new Error('session.prompt failed: unexpected status'); })
    .mockImplementation(sendResolvingSelection);
  const sentContext = (call: number) => send.mock.calls[call]?.[0].context?.map(({ text }) => text) ?? [];
  try {
    await withComposer(async ({ sessionId, view, type, key }) => {
      await act(async () => attachmentInput.useInputStore.getState().setPendingSyntheticParts(conflictParts()));
      await type('Resolve the conflicts');
      await key('Enter');
      expect(view.state.doc.toString()).toBe('Resolve the conflicts');
      await act(async () => useSessionUIStore.setState({ currentSessionId: `${sessionId}_other` }));
      await settle();
      await type('Another question');
      await key('Enter');
      expect(sentContext(1)).toEqual([]);
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      expect(view.state.doc.toString()).toBe('Resolve the conflicts');
      await key('Enter');
      expect(send.mock.calls.length).toBe(3);
      expect(sentContext(2)).toEqual(['conflict details', 'conflict payload']);
    });
  } finally {
    attachmentInput.useInputStore.getState().setPendingSyntheticParts(null);
    send.mockRestore();
  }
});

test('a queued row Send leaves the composer its recovered hidden context for the composer\'s own retry', async () => {
  const send = spyOn(opencodeClient, 'sendMessage')
    .mockImplementationOnce(async () => { throw new Error('session.prompt failed: unexpected status'); })
    .mockImplementation(sendResolvingSelection);
  const queued = { id: 'queued-other', content: 'other follow up', text: 'other follow up', createdAt: 1, sendConfig: { providerID: 'provider', modelID: 'model' } };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  try {
    await withComposer(async ({ sessionId, container, type, key }) => {
      await act(async () => attachmentInput.useInputStore.getState().setPendingSyntheticParts(conflictParts()));
      await type('Resolve the conflicts');
      await key('Enter');
      const identity = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(identity)]: [queued] } }));
      await clickQueuedSend(container);
      expect(send.mock.calls.length).toBe(2);
      expect(send.mock.calls[1]?.[0].context ?? []).toEqual([]);
      expect(hiddenContext()).toEqual(['conflict details', 'conflict payload']);
    });
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    attachmentInput.useInputStore.getState().setPendingSyntheticParts(null);
    take.mockRestore();
    send.mockRestore();
  }
});

test('a send that waits for a file while the user opens another session sends its own hidden context and leaves that session\'s', async () => {
  const originalFetch = globalThis.fetch;
  const send = spyOn(opencodeClient, 'sendMessage')
    .mockImplementationOnce(async () => { throw new Error('session.prompt failed: unexpected status'); })
    .mockImplementation(sendResolvingSelection);
  // FileReader is browser-owned; the mention read and composer submit stay real.
  const prepare = spyOn(attachmentInput, 'prepareLocalAttachments').mockImplementation(async (file) => [{
    id: 'shot', file, filename: file.name, mimeType: 'image/png', size: file.size,
    dataUrl: 'data:image/png;base64,c2hvdA==', source: 'local',
  }]);
  let release!: (response: Response) => void;
  let started!: () => void;
  const reading = new Promise<void>((resolve) => { started = resolve; });
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('/api/fs/raw')) {
      started();
      return new Promise<Response>((resolve) => { release = resolve; });
    }
    return originalFetch(input, init);
  };
  try {
    await withComposer(async ({ sessionId, container, type, key, choose }) => {
      const other = `${sessionId}_other`;
      await act(async () => useSessionUIStore.setState({ currentSessionId: other }));
      await settle();
      await act(async () => attachmentInput.useInputStore.getState().setPendingSyntheticParts(conflictParts()));
      await type('Resolve the conflicts');
      await key('Enter');
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      await act(async () => attachmentInput.useInputStore.getState().setPendingSyntheticParts([{ text: 'notes for A', synthetic: true }, { text: 'recovered for A', synthetic: true, id: 'msg_0000000000aaRecovered1' }]));
      useFileSearchStore.setState({ searchFiles: async () => [{ name: 'shot.png', path: `${DIRECTORY}/shot.png`, relativePath: 'shot.png' }] });
      await type('@shot');
      await choose('shot.png');
      await act(async () => {
        container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await reading;
      });
      await act(async () => useSessionUIStore.setState({ currentSessionId: other }));
      await settle();
      await act(async () => release(new Response('image bytes')));
      await settle();
      expect(send.mock.calls.length).toBe(2);
      expect(send.mock.calls[1]?.[0].context?.map(({ text }) => text)).toEqual(['notes for A', 'recovered for A']);
      expect(send.mock.calls[1]?.[0].context?.[1]?.id).toBe('msg_0000000000aaRecovered1');
      expect(hiddenContext()).toEqual(['conflict details', 'conflict payload']);
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      expect(hiddenContext()).toBeNull();
    });
  } finally {
    globalThis.fetch = originalFetch;
    attachmentInput.useInputStore.getState().setPendingSyntheticParts(null);
    prepare.mockRestore();
    send.mockRestore();
  }
});

// Holds the read of a mentioned image until the test releases it. FileReader is browser-owned; the mention read and
// composer submit stay real.
const holdImageRead = () => {
  const originalFetch = globalThis.fetch;
  const prepare = spyOn(attachmentInput, 'prepareLocalAttachments').mockImplementation(async (file) => [{
    id: 'shot', file, filename: file.name, mimeType: 'image/png', size: file.size,
    dataUrl: 'data:image/png;base64,c2hvdA==', source: 'local',
  }]);
  let release!: (response: Response) => void;
  let started!: () => void;
  const reading = new Promise<void>((resolve) => { started = resolve; });
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('/api/fs/raw')) {
      started();
      return new Promise<Response>((resolve) => { release = resolve; });
    }
    return originalFetch(input, init);
  };
  return {
    reading,
    release: () => act(async () => release(new Response('image bytes'))),
    restore: () => { globalThis.fetch = originalFetch; prepare.mockRestore(); },
  };
};

const sendWithImage = async ({ container, type, choose }: Composer, reading: Promise<void>) => {
  useFileSearchStore.setState({ searchFiles: async () => [{ name: 'shot.png', path: `${DIRECTORY}/shot.png`, relativePath: 'shot.png' }] });
  await type('@shot');
  await choose('shot.png');
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await reading;
  });
};

test('a send that waits for a file while the user opens another session leaves that session\'s text and draft as they are', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  const image = holdImageRead();
  try {
    await withComposer(async (composer) => {
      const { sessionId, view } = composer;
      const draftA = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      const draftB = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId: `${sessionId}_other` };
      writeChatDraft(draftB, 'B draft @coder', ['coder']);
      await sendWithImage(composer, image.reading);
      await act(async () => useSessionUIStore.setState({ currentSessionId: draftB.sessionId }));
      await settle();
      expect(view.state.doc.toString()).toBe('B draft @coder');
      await image.release();
      await settle();
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe('B draft @coder');
      expect(readChatDraft(draftB)).toEqual({ text: 'B draft @coder', confirmedMentions: new Set(['coder']) });
      expect(readChatDraft(draftA).text).toBe('');
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      expect(view.state.doc.toString()).toBe('');
    });
  } finally {
    image.restore();
    send.mockRestore();
  }
});

test('a send that waits for a file keeps what the user typed in its draft before opening another session', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  const image = holdImageRead();
  try {
    await withComposer(async (composer) => {
      const { sessionId, view, type } = composer;
      await sendWithImage(composer, image.reading);
      await type('and more');
      const typed = view.state.doc.toString();
      await act(async () => useSessionUIStore.setState({ currentSessionId: `${sessionId}_other` }));
      await settle();
      await image.release();
      await settle();
      await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId }));
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe(typed);
    });
  } finally {
    image.restore();
    send.mockRestore();
  }
});

test('a send that waits for a file sends what it took and keeps what the user types meanwhile in the open draft', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  const image = holdImageRead();
  try {
    await withComposer(async (composer) => {
      const { sessionId, view, type } = composer;
      await sendWithImage(composer, image.reading);
      const taken = view.state.doc.toString();
      await type('@coder ');
      const typed = view.state.doc.toString();
      await image.release();
      await settle();
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(send.mock.calls[0]?.[0].text).toBe(taken);
      expect(view.state.doc.toString()).toBe(typed);
      expect(readChatDraft({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId }).confirmedMentions).toEqual(new Set(['shot.png']));
    });
  } finally {
    image.restore();
    send.mockRestore();
  }
});

test('a queue write that waits for a file queues what it took and keeps what the user types meanwhile in the open draft', async () => {
  const image = holdImageRead();
  const queued: string[] = [];
  const add = spyOn(useMessageQueueStore.getState(), 'addToQueue').mockImplementation(async (_target, message) => { queued.push(message.content); });
  const { followUpBehavior } = useMessageQueueStore.getState();
  try {
    await withComposer(async ({ sessionId, view, type, choose }) => {
      await act(async () => {
        useMessageQueueStore.setState({ followUpBehavior: 'queue' });
        getSyncChildStores().ensureChild(DIRECTORY, { bootstrap: false }).setState({ session_status: { [sessionId]: { type: 'busy' } } });
      });
      useFileSearchStore.setState({ searchFiles: async () => [{ name: 'shot.png', path: `${DIRECTORY}/shot.png`, relativePath: 'shot.png' }] });
      await type('@shot');
      await choose('shot.png');
      const taken = view.state.doc.toString();
      await act(async () => {
        view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await image.reading;
      });
      await type('@coder ');
      const typed = view.state.doc.toString();
      await image.release();
      await settle();
      await settle();
      expect(queued).toEqual([taken]);
      expect(view.state.doc.toString()).toBe(typed);
      expect(readChatDraft({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId }).confirmedMentions).toEqual(new Set(['shot.png']));
    });
  } finally {
    await act(async () => useMessageQueueStore.setState({ followUpBehavior }));
    image.restore();
    add.mockRestore();
  }
});

test('a rejected queue write that waited for a file gives its text back after what the user typed, also after a leading blank line', async () => {
  const image = holdImageRead();
  const queued: string[] = [];
  const add = spyOn(useMessageQueueStore.getState(), 'addToQueue').mockImplementation(async (_target, message) => { queued.push(message.content); throw new Error('queue write failed'); });
  const { followUpBehavior } = useMessageQueueStore.getState();
  try {
    await withComposer(async ({ sessionId, view, type, choose }) => {
      await act(async () => {
        useMessageQueueStore.setState({ followUpBehavior: 'queue' });
        getSyncChildStores().ensureChild(DIRECTORY, { bootstrap: false }).setState({ session_status: { [sessionId]: { type: 'busy' } } });
      });
      useFileSearchStore.setState({ searchFiles: async () => [{ name: 'shot.png', path: `${DIRECTORY}/shot.png`, relativePath: 'shot.png' }] });
      await type('@shot');
      await choose('shot.png');
      // The queue drops the leading blank line from the text it queues and gives back.
      await act(async () => view.dispatch({ changes: { from: 0, insert: '\n' } }));
      const taken = view.state.doc.toString().replace(/^\n+/, '');
      await act(async () => {
        view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await image.reading;
      });
      await type('@coder ');
      const typed = view.state.doc.toString();
      await image.release();
      await settle();
      await settle();
      expect(queued).toEqual([taken]);
      expect(view.state.doc.toString()).toBe(`${typed}\n\n${taken}`);
    });
  } finally {
    await act(async () => useMessageQueueStore.setState({ followUpBehavior }));
    image.restore();
    add.mockRestore();
  }
});

test('a send that waits for a file and then fails gives its text back after what the user typed before and after it', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async () => { throw new Error('session.prompt failed: unexpected status'); });
  const image = holdImageRead();
  try {
    await withComposer(async (composer) => {
      const { view, type } = composer;
      await sendWithImage(composer, image.reading);
      const taken = view.state.doc.toString();
      await type('and more');
      await act(async () => view.dispatch({ changes: { from: 0, insert: 'First this. ' } }));
      const typed = view.state.doc.toString();
      await image.release();
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe(`${typed}\n\n${taken}`);
    });
  } finally {
    image.restore();
    send.mockRestore();
  }
});

test('a send that fails after the user replaced the open draft gives its text back next to the new draft', async () => {
  let replace: () => Promise<void> = async () => {};
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async () => {
    await replace();
    throw new Error('session.prompt failed: unexpected status');
  });
  const image = holdImageRead();
  try {
    await withComposer(async (composer) => {
      const { view, type } = composer;
      await sendWithImage(composer, image.reading);
      const taken = view.state.doc.toString();
      await type('and more');
      replace = async () => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'a new question' } }); };
      await image.release();
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe(`a new question\n\n${taken}`);
    });
  } finally {
    image.restore();
    send.mockRestore();
  }
});

test('a send that fails after the user replaced the waiting draft with text that contains it gives its text back', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async () => { throw new Error('session.prompt failed: unexpected status'); });
  const image = holdImageRead();
  try {
    await withComposer(async (composer) => {
      const { view } = composer;
      await sendWithImage(composer, image.reading);
      const taken = view.state.doc.toString();
      const replacement = `Should I keep ${taken}or drop it?`;
      await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: replacement } }));
      await image.release();
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe(`${replacement}\n\n${taken}`);
    });
  } finally {
    image.restore();
    send.mockRestore();
  }
});

test('a send that fails after the composer cleared gives its text back next to a new draft that mentions it', async () => {
  let typeNew: () => Promise<void> = async () => {};
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async () => {
    await typeNew();
    throw new Error('session.prompt failed: unexpected status');
  });
  try {
    await withComposer(async ({ view, type, key }) => {
      await type('Continue');
      typeNew = async () => { view.dispatch({ changes: { from: 0, insert: 'Should I rename the Continue button?' } }); };
      await key('Enter');
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe('Should I rename the Continue button?\n\nContinue');
    });
  } finally {
    send.mockRestore();
  }
});

test('a preset that restarts after a file attaches sends its first text once and keeps the draft edited meanwhile', async () => {
  const originalFetch = globalThis.fetch;
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  let attach!: () => void;
  const prepare = spyOn(attachmentInput, 'prepareLocalAttachments').mockImplementation(async (file) => {
    if (file.name === 'photo.png') await new Promise<void>((resolve) => { attach = resolve; });
    return [{ id: file.name, file, filename: file.name, mimeType: 'image/png', size: file.size, dataUrl: 'data:image/png;base64,c2hvdA==', source: 'local' }];
  });
  globalThis.fetch = async (input, init) => (String(input).includes('/api/fs/raw') ? new Response('notes') : originalFetch(input, init));
  try {
    await withComposer(async ({ sessionId, container, view, type, choose }) => {
      useFileSearchStore.setState({ searchFiles: async () => [{ name: 'notes.png', path: `${DIRECTORY}/notes.png`, relativePath: 'notes.png' }] });
      await type('@notes');
      await choose('notes.png');
      const picker = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(picker, 'files', { value: [new File(['photo'], 'photo.png', { type: 'image/png' })], configurable: true });
      await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })));
      const draft = view.state.doc.toString();
      await act(async () => attachmentInput.useInputStore.getState().requestPresetSubmit('Review this', 'skill'));
      await type('and more');
      const typed = view.state.doc.toString();
      await act(async () => attach());
      await settle();
      await settle();
      expect(send.mock.calls.map(([message]) => message.text)).toEqual([`Review this\n${draft.trim()}`]);
      expect(view.state.doc.toString()).toBe(typed);
      expect(readChatDraft({ runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId }).confirmedMentions).toEqual(new Set(['notes.png']));
    });
  } finally {
    globalThis.fetch = originalFetch;
    prepare.mockRestore();
    send.mockRestore();
  }
});

test('a large video waiting for a choice disables Send and keeps a starter in the composer until Cancel', async () => {
  const names = ['Worker', 'VideoEncoder', 'VideoDecoder'];
  const previous = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const name of names) Object.defineProperty(globalThis, name, { value: class {}, configurable: true, writable: true });
  try {
    await withComposer(async ({ container, view, type }) => {
      await type('Watch this');
      const send = () => container.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!;
      expect(send().disabled).toBe(false);
      const clip = new File([new Uint8Array(8)], 'clip.mp4', { type: 'video/mp4' });
      Object.defineProperty(clip, 'size', { value: 101 * 1024 * 1024 });
      const picker = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(picker, 'files', { value: [clip], configurable: true });
      await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })));
      await settle();
      const cancel = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Cancel')!;
      expect(send().disabled).toBe(true);
      await act(async () => attachmentInput.useInputStore.getState().requestPresetSubmit('Review this', 'skill'));
      await settle();
      expect(view.state.doc.toString()).toBe('Review this\nWatch this');
      await act(async () => cancel.click());
      expect(send().disabled).toBe(false);
    });
  } finally {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test('a send that waits for a file while its session moves to another folder leaves the composer empty', async () => {
  const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(sendResolvingSelection);
  const image = holdImageRead();
  try {
    await withComposer(async (composer) => {
      const { view } = composer;
      await sendWithImage(composer, image.reading);
      await act(async () => useSessionUIStore.setState({ currentSessionDirectory: `${DIRECTORY}/worktree` }));
      await settle();
      await image.release();
      await settle();
      expect(send.mock.calls.length).toBe(1);
      expect(view.state.doc.toString()).toBe('');
    });
  } finally {
    image.restore();
    send.mockRestore();
  }
});

test('a retry after the second context request failed leaves one copy of each part in the session', async () => {
  const originalFetch = globalThis.fetch;
  // OpenCode keeps one record per synthetic id in a session and answers a repeated id with that record.
  const records = new Map<string, string>();
  let contextRequests = 0;
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), 'http://localhost/'), init);
    const path = new URL(request.url).pathname;
    if (/^\/api\/session\/[^/]+\/synthetic$/.test(path)) {
      const body = await request.clone().json();
      contextRequests += 1;
      if (contextRequests === 2) return new Response('boom', { status: 500 });
      if (!records.has(body.id)) records.set(body.id, body.text);
      return Response.json({ data: { id: body.id } });
    }
    if (/^\/api\/session\/[^/]+\/prompt$/.test(path)) return Response.json({ data: { id: 'msg' } });
    return originalFetch(input, init);
  };
  try {
    await withComposer(async ({ view, type, key }) => {
      await act(async () => attachmentInput.useInputStore.getState().setPendingSyntheticParts(conflictParts()));
      await type('Resolve the conflicts');
      await key('Enter');
      expect(records.size).toBe(1);
      expect(view.state.doc.toString()).toBe('Resolve the conflicts');
      await key('Enter');
      expect(view.state.doc.toString()).toBe('');
      expect([...records.values()]).toEqual(['conflict details', 'conflict payload']);
    });
  } finally {
    globalThis.fetch = originalFetch;
    attachmentInput.useInputStore.getState().setPendingSyntheticParts(null);
  }
});

test('a queued row Send that fails gives its context back with the ids it went out under, and the retry leaves one copy of each part', async () => {
  const originalFetch = globalThis.fetch;
  // OpenCode keeps one record per synthetic id in a session; the first part went in before the draft was queued.
  const records = new Map<string, string>([['msg_0000000000aaRecovered1', 'conflict details']]);
  let contextRequests = 0;
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), 'http://localhost/'), init);
    const path = new URL(request.url).pathname;
    if (/^\/api\/session\/[^/]+\/synthetic$/.test(path)) {
      const body = await request.clone().json();
      contextRequests += 1;
      if (contextRequests === 3) return new Response('boom', { status: 500 });
      if (!records.has(body.id)) records.set(body.id, body.text);
      return Response.json({ data: { id: body.id } });
    }
    if (/^\/api\/session\/[^/]+\/prompt$/.test(path)) return Response.json({ data: { id: 'msg' } });
    if (/^\/api\/session\/[^/]+\/model$/.test(path)) return new Response(null, { status: 204 });
    return originalFetch(input, init);
  };
  const queued = {
    id: 'queued-recovered', content: 'Resolve the conflicts', text: 'Resolve the conflicts', createdAt: 1, sendConfig: { providerID: 'provider', modelID: 'model' },
    context: [
      { kind: 'synthetic' as const, text: 'conflict details', id: 'msg_0000000000aaRecovered1' },
      { kind: 'synthetic' as const, text: 'conflict payload' },
      { kind: 'synthetic' as const, text: 'conflict files' },
    ],
  };
  const take = spyOn(useMessageQueueStore.getState(), 'takeForSend').mockResolvedValue([queued]);
  try {
    await withComposer(async ({ sessionId, container, view, key }) => {
      const identity = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
      await act(async () => useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(identity)]: [queued] } }));
      await clickQueuedSend(container);
      await act(async () => useMessageQueueStore.setState({ queuedMessages: {} }));
      expect(view.state.doc.toString()).toBe('Resolve the conflicts');
      await key('Enter');
      expect(view.state.doc.toString()).toBe('');
      expect([...records.values()]).toEqual(['conflict details', 'conflict payload', 'conflict files']);
    });
  } finally {
    globalThis.fetch = originalFetch;
    useMessageQueueStore.setState({ queuedMessages: {} });
    attachmentInput.useInputStore.getState().setPendingSyntheticParts(null);
    take.mockRestore();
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

test('opening a multi-run from an answer keeps the prompt in the new draft and the source draft intact', async () => {
  const { openParallelComposer } = await import('@/lib/multirun/openParallelComposer');
  const { MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT } = await import('@/lib/messages/executionMeta');
  await withComposer(async ({ sessionId, container, view, type }) => {
    const source = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId };
    const original = 'unfinished question';
    await type(original);
    for (const answer of ['Bumped. Two errors came up.', 'The second answer']) {
      const prompt = `${MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT}\n\n${answer}`;
      await act(async () => openParallelComposer(prompt));
      await settle();
      const leave = container.querySelector<HTMLButtonElement>('button[aria-label="Leave parallel mode"]');
      if (!leave) throw new Error('The multi-run composer did not open');
      expect(useUIStore.getState().parallelComposerRequest).toBeNull();
      expect(view.state.doc.toString()).toBe(prompt);
      expect(readChatDraft(source).text).toBe(original);
      await act(async () => leave.click());
      await settle();
      expect(container.querySelector('[data-parallel-composer]')).toBeNull();
      expect(view.state.doc.toString()).toBe(prompt);
    }
  });
});

for (const cancelled of [false, true]) test(`a saved project draft keeps its text and attachments with a ${cancelled ? 'cancelled' : 'pending empty'} multi-run request`, async () => {
  const { workDraftComposerKey } = await import('@/lib/chatDraftPersistence');
  await withComposer(async ({ sessionId, container, view }) => {
    const workDraftId = `saved-${sessionId}`;
    const draft = { runtimeKey: getRuntimeKey(), directory: DIRECTORY, sessionId: workDraftComposerKey(workDraftId) };
    const text = 'saved notes [notes.txt]';
    writeChatDraft(draft, text, []);
    const note = { id: 'notes', filename: 'notes.txt', file: new File(['notes'], 'notes.txt'), size: 5,
      source: 'local' as const, mimeType: 'text/plain', dataUrl: 'data:text/plain;base64,bm90ZXM=' };
    await act(async () => {
      attachmentInput.useInputStore.getState().setAttachedFiles([note], draft);
      useUIStore.getState().requestParallelComposer(cancelled ? 'cancelled answer' : '');
    });
    const pending = useUIStore.getState().parallelComposerRequest;
    if (!pending) throw new Error('Expected the request to wait for a project draft');
    expect(pending.prompt).toBe(cancelled ? 'cancelled answer' : '');
    expect(container.querySelector('[data-parallel-composer]')).toBeNull();
    if (cancelled) await act(async () => useUIStore.getState().consumeParallelComposerRequest(pending.id));
    await act(async () => useSessionUIStore.getState().openNewSessionDraft({
      workDraftId, target: 'project', selectedProjectId: 'project', directoryOverride: DIRECTORY,
    }));
    await settle();
    expect(useUIStore.getState().parallelComposerRequest).toBeNull();
    expect(Boolean(container.querySelector('[data-parallel-composer]'))).toBe(!cancelled);
    expect(view.state.doc.toString()).toBe(text);
    expect(attachmentInput.useInputStore.getState().attachedFiles).toEqual([note]);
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
      await withComposer(async ({ view, type, rows }) => {
        useFileSearchStore.setState({ searchFiles: async (directory) => { searches.push(directory); return []; } });
        expect(commands.mock.calls.map(([directory]) => directory)).toEqual(pinned ? [] : [DIRECTORY]);
        expect(skillRequests).toEqual(pinned ? [] : [DIRECTORY]);
        await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } }));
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
