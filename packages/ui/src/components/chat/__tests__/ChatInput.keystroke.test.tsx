import { startCountingRenders, stopCountingRenders } from '@/test/componentRenders';
import { afterAll, expect, spyOn, test } from 'bun:test';
import { plugin } from 'bun';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { AutoReviewRun } from '@/stores/useAutoReviewStore';
import type { Session } from '@/lib/opencode/model';
import { AUTO_MODEL_ID, AUTO_PROVIDER_ID } from '@/lib/routing/autoModel';
import type { EditorView as CodeMirrorView } from '@codemirror/view';
import type { Root } from 'react-dom/client';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser,
  Window: browser.Window,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  sessionStorage: browser.sessionStorage,
  Node: browser.Node,
  Text: browser.Text,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  HTMLTextAreaElement: browser.HTMLTextAreaElement,
  HTMLFormElement: browser.HTMLFormElement,
  Range: browser.Range,
  Selection: browser.Selection,
  DocumentFragment: browser.DocumentFragment,
  Event: browser.Event,
  KeyboardEvent: browser.KeyboardEvent,
  MouseEvent: browser.MouseEvent,
  FocusEvent: browser.FocusEvent,
  InputEvent: browser.InputEvent,
  CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  IntersectionObserver: browser.IntersectionObserver,
  matchMedia: browser.matchMedia.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  customElements: browser.customElements,
  HTMLDivElement: browser.HTMLDivElement,
  HTMLSpanElement: browser.HTMLSpanElement,
  SVGElement: browser.SVGElement,
  ShadowRoot: browser.ShadowRoot,
  CSSStyleSheet: browser.CSSStyleSheet,
  DOMParser: browser.DOMParser,
  IS_REACT_ACT_ENVIRONMENT: true,
});

// Nothing typed here reaches a server; settings retain the admitted project. A settings save's
// answer can land mid-test, and the client applies it to the stores; a 204 applies nothing.
spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : input.toString(), 'http://localhost/').pathname;
  if (path === '/api/config/settings' && init?.method === 'PUT') return new Response(null, { status: 204 });
  if (path === '/api/config/settings') return Response.json({ projects: [{ id: 'project', path: '/workspace' }] });
  if (path.endsWith('/location')) {
    return Response.json({ directory: '/workspace', project: { id: 'project', directory: '/workspace', canonical: '/workspace' } });
  }
  if (path.endsWith('/session')) return Response.json({ data: [] });
  return Response.json({});
});

// Vite-only module forms the composer's import graph reaches.
plugin({
  name: 'composer-keystroke-vite-modules',
  setup(build) {
    // A load transform, as the sibling tests do it, and never an onResolve into a namespace of
    // its own: Bun keeps transpiled files in a cache on disk that every test process shares, and
    // a rewritten import specifier cached from this file broke every later file that imports
    // the rewritten module.
    build.onLoad({ filter: /useProviderLogo\.ts$/ }, ({ path }) => {
      const directory = resolve(dirname(path), '../assets/provider-logos');
      const logos = Object.fromEntries(readdirSync(directory).filter((name) => name.endsWith('.svg')).map((name) => [
        `../assets/provider-logos/${name}`, pathToFileURL(resolve(directory, name)).href,
      ]));
      return { contents: readFileSync(path, 'utf8').replace(/import\.meta\.glob<string>\([\s\S]*?\);/, `${JSON.stringify(logos)};`), loader: 'ts' };
    });
  },
});

const { act, Profiler } = await import('react');
const { createRoot } = await import('react-dom/client');
const { EditorView } = await import('@codemirror/view');
const { setLanguageContext } = await import('../composer/editor/composerLanguage');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { ChatInput } = await import('../ChatInput');
const { SyncProvider } = await import('@/sync/sync-context');
const { useDirectoryStore, ensureHomeDirectoryResolved } = await import('@/stores/useDirectoryStore');
const { updateDesktopSettings } = await import('@/lib/persistence');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { OpenCode } = await import('@opencode/client');

const sdk = OpenCode.make({
  baseUrl: 'https://sync.test',
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith('/event')) {
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    }
    const body = path.endsWith('/location')
      ? { directory: '/workspace', project: { id: 'project', directory: '/workspace', canonical: '/workspace' } }
      : path.endsWith('/session/active') ? {}
      : { data: [] };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  },
});

// SAFETY: Mounting and typing read only the runtime descriptor and the
// source-control object's identity; no runtime API method is invoked.
const runtimeAPIs = { runtime: { platform: 'web', isDesktop: false, isVSCode: false }, sourceControl: {} } as RuntimeAPIs;

const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
useProjectsStore.setState({ projects: [{ id: 'project', path: '/workspace' }] });
const { dispatchPromptHistorySearch } = await import('../composer/state/promptHistorySearchRoute');
const { createInputHistoryIdentity, useInputHistoryStore } = await import('@/stores/useInputHistoryStore');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useContextStore } = await import('@/stores/contextStore');
const { useSelectionStore } = await import('@/sync/selection-store');
const { useMessageQueueStore } = await import('@/stores/messageQueueStore');
const { ChatColumnActionsContext, ChatColumnSessionContext } = await import('../chatColumnSession');
const { useConnectionRecoveryStore } = await import('@/components/connection/connectionRecovery');
const { startConnectionRecoveryWatch } = await import('@/components/connection/watchConnectionRecovery');
const { useServerAvailabilityStore } = await import('@/lib/serverAvailability');
const { waitForConnectionOrThrow } = await import('@/sync/session-actions');
const { opencodeClient } = await import('@/lib/opencode/client');
const { stopCurrentOperation } = await import('@/sync/prompt-take-back');
const { useUIStore } = await import('@/stores/useUIStore');
const { observeNativeKeyboardHeight } = await import('@/lib/hardwareKeyboard');
const { useGuestsStore } = await import('@/lib/guests/store');
const { useAutoReviewStore } = await import('@/stores/useAutoReviewStore');
const { useGlobalBlockingRequestsStore } = await import('@/sync/global-blocking-requests');
const { useBtwStore } = await import('@/stores/useBtwStore');

// Stands in for the window keydown listener that useKeyboardShortcuts installs
// for search_prompt_history: the combo match is the dispatcher's job, and the
// route it hands the event to is the real one the composer registers.
window.addEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key === 'ArrowUp' && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    dispatchPromptHistorySearch(event);
  }
});

const KEYSTROKES = 20;

type TypingCost = {
  commits: number;
  renderMs: number;
  componentRenders: number;
  languageContextUpdates: number;
  rendersByComponent: Map<string, number>;
};

type ComposerRun = {
  commits: number;
  renderMs: number;
  languageContextUpdates: number;
  rendersByComponent: Map<string, number>;
};

/** Mounts a fresh composer, counts the renders `drive` causes, and unmounts it. */
const countComposerRenders = async (
  scenario: 'session' | 'draft',
  drive: (view: InstanceType<typeof EditorView>) => Promise<void>,
  probe?: React.ReactNode,
): Promise<ComposerRun> => {
  useDirectoryStore.setState({ currentDirectory: '/workspace' });
  useSessionUIStore.setState(scenario === 'session'
    ? { currentSessionId: 'ses_typing', currentSessionDirectory: '/workspace' }
    : {
        currentSessionId: null,
        currentSessionDirectory: null,
        newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: true, target: 'project', directoryOverride: '/workspace' },
      });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let commits = 0;
  let renderMs = 0;
  try {
    await act(async () => {
      root.render(
        <RuntimeAPIContext.Provider value={runtimeAPIs}>
          <ThemeSystemProvider>
            <I18nProvider>
              <SyncProvider sdk={sdk} directory="/workspace">
                <Profiler id="composer" onRender={(_id, _phase, actual) => { commits += 1; renderMs += actual; }}>
                  <ChatInput />
                  {probe}
                </Profiler>
              </SyncProvider>
            </I18nProvider>
          </ThemeSystemProvider>
        </RuntimeAPIContext.Provider>,
      );
    });
    await act(async () => {
      // Home discovery queues a settings echo that can otherwise land during typing.
      await ensureHomeDirectoryResolved();
      await updateDesktopSettings({});
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });

    const content = container.querySelector<HTMLElement>('.cm-content');
    const view = content ? EditorView.findFromDOM(content) : null;
    if (!view) throw new Error('The composer editor did not mount');

    let languageContextUpdates = 0;
    const update = view.update.bind(view);
    view.update = (transactions) => {
      if (transactions.some((transaction) => transaction.effects.some((effect) => effect.is(setLanguageContext)))) {
        languageContextUpdates += 1;
      }
      update(transactions);
    };

    commits = 0;
    renderMs = 0;
    startCountingRenders();
    await drive(view);
    return { commits, renderMs, languageContextUpdates, rendersByComponent: stopCountingRenders() };
  } finally {
    stopCountingRenders();
    await act(async () => root.unmount());
    container.remove();
  }
};

/** Mounts a fresh composer, types KEYSTROKES characters, and reports the per-keystroke cost. */
const measureTyping = async (scenario: 'session' | 'draft'): Promise<TypingCost> => {
  const run = await countComposerRenders(scenario, async (view) => {
    for (let index = 0; index < KEYSTROKES; index += 1) {
      await act(async () => {
        view.dispatch({ changes: { from: view.state.doc.length, insert: 'a' }, userEvent: 'input.type' });
      });
    }
    // The instrument has to have fired: every keystroke reaches the editor.
    expect(view.state.doc.length).toBe(KEYSTROKES);
  });
  const componentRenders = [...run.rendersByComponent.values()].reduce((sum, count) => sum + count, 0);
  const cost: TypingCost = {
    commits: run.commits / KEYSTROKES,
    renderMs: run.renderMs / KEYSTROKES,
    componentRenders: componentRenders / KEYSTROKES,
    languageContextUpdates: run.languageContextUpdates,
    rendersByComponent: run.rendersByComponent,
  };
  console.log(`[${scenario}] commits/keystroke=${cost.commits} renderMs/keystroke=${cost.renderMs.toFixed(2)} componentRenders/keystroke=${cost.componentRenders} languageContextUpdates=${cost.languageContextUpdates}`);
  console.log([...run.rendersByComponent.entries()].map(([name, count]) => `${name}:${count / KEYSTROKES}`).sort().join(' '));
  return cost;
};

afterAll(() => {
  browser.close();
});

/**
 * Children of the composer that do not depend on the draft text. Each may
 * render once over the run, on the first keystroke, when the composer turns
 * from empty to sendable; never on every keystroke.
 *
 * Before this guard (same scenario, 20 keystrokes): an existing session
 * rendered 23 components and re-tokenized the editor's language context on
 * every keystroke; a new-session draft rendered 52 components per keystroke.
 * Then ChatInputComponent itself still rendered on every keystroke, because
 * the draft text was its state; the text now lives in `composerText`.
 */
const TEXT_INDEPENDENT_CHILDREN = [
  'ComposerFooterView',
  'ComposerAutocompletePopupsView',
  'PermissionDockView',
  'FormDockView',
  'BtwPanelView',
  'DraftTargetSelectorsView',
  'DraftPresetChipsView',
  'ReviewFlowDialogView',
  'QueuedMessagesStrip',
  'ComposerDictation',
  'SessionGoalObjectiveCounter',
];

const expectNothingFollowsTheText = (cost: TypingCost) => {
  // Once, when the first key makes the composer sendable.
  expect(cost.rendersByComponent.get('ChatInputComponent') ?? 0).toBe(1);
  expect(cost.languageContextUpdates).toBe(0);
  for (const name of TEXT_INDEPENDENT_CHILDREN) {
    // Paired with the name so a failure says which child followed the text.
    const renders = cost.rendersByComponent.get(name) ?? 0;
    expect([name, renders]).toEqual([name, Math.min(renders, 1)]);
  }
};

test('typing in an existing session re-renders the composer only on the first key', async () => {
  expectNothingFollowsTheText(await measureTyping('session'));
});

test('typing in a new-session draft re-renders the composer only on the first key', async () => {
  expectNothingFollowsTheText(await measureTyping('draft'));
});

const STREAMED_STEPS = 10;

const streamedSession = (updated: number): Session => ({
  id: 'ses_typing',
  projectID: 'project',
  directory: '/workspace',
  title: 'Streaming',
  time: { created: 1, updated },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

/**
 * A streamed step replaces the directory's session list (`session.updated`
 * moves `time.updated`); nothing the composer shows changes with it.
 *
 * Before this guard (same scenario, 10 steps): ChatInputComponent and the
 * editor rendered once per step, through the session list read for the
 * file-search directory.
 */
test('a streaming session updating its record does not re-render the composer', async () => {
  const run = await countComposerRenders('session', async () => {
    // The mounted provider's store, so read only once it is mounted.
    const store = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
    await act(async () => { store.setState({ session: [streamedSession(1)] }); });
    startCountingRenders();
    for (let step = 2; step <= STREAMED_STEPS + 1; step += 1) {
      await act(async () => { store.setState({ session: [streamedSession(step)] }); });
    }
    // The stimulus has to have landed: the store holds the last step.
    expect(store.getState().session[0]?.time.updated).toBe(STREAMED_STEPS + 1);
  });
  expect(run.rendersByComponent.get('ChatInputComponent') ?? 0).toBe(0);
  expect(run.rendersByComponent.get('ComposerEditor') ?? 0).toBe(0);
});

test('the column ignores streaming timestamps and respects a legacy move pointer', async () => {
  const { useColumnPromptReadOnly } = await import('../column/useColumnPromptReadOnly');
  let observed: ReturnType<typeof useColumnPromptReadOnly> | undefined;
  let renders = 0;
  const PromptOwnershipProbe = () => {
    renders += 1;
    observed = useColumnPromptReadOnly({
      currentSessionId: 'ses_typing',
      effectiveSessionDirectory: '/workspace',
      readOnly: false,
    });
    return null;
  };
  await countComposerRenders('session', async () => {
    const store = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
    await act(async () => { store.setState({ session: [streamedSession(1)] }); });
    expect(observed?.promptReadOnly).toBe(false);
    renders = 0;
    for (let step = 2; step <= STREAMED_STEPS + 1; step += 1) {
      await act(async () => { store.setState({ session: [streamedSession(step)] }); });
    }
    expect(store.getState().session[0]?.time.updated).toBe(STREAMED_STEPS + 1);
    expect(renders).toBe(0);

    await act(async () => {
      store.setState({ session: [{
        ...streamedSession(STREAMED_STEPS + 1),
        metadata: { openchamber: { movedTo: {
          nodeId: 'machine', machine: 'Build machine', sessionId: 'ses_moved', directory: '/checkout',
          key: '/nodes/machine/checkout', at: 20, sourceSessionId: 'ses_typing',
        } } },
      }] });
    });
    expect(observed?.promptReadOnly).toBe(true);
    expect(renders).toBe(1);
  }, <PromptOwnershipProbe />);
});

type MountedComposer = { container: HTMLDivElement; root: Root; view: CodeMirrorView };

const SEARCH_SESSION_ID = 'ses_prompt_history_search';
const PINNED_SESSION_ID = 'ses_pinned';

/** Mounts the composer on a fixed session (and a pinned column when asked) and sets its draft text to `draftText`. */
const mountComposer = async (draftText: string, { pinned = false } = {}): Promise<MountedComposer> => {
  useDirectoryStore.setState({ currentDirectory: '/workspace' });
  useSessionUIStore.setState({ currentSessionId: SEARCH_SESSION_ID, currentSessionDirectory: '/workspace' });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <RuntimeAPIContext.Provider value={runtimeAPIs}>
        <ThemeSystemProvider>
          <I18nProvider>
            <SyncProvider sdk={sdk} directory="/workspace">
              <ChatInput />
              {pinned && (
                <ChatColumnSessionContext.Provider value={{ sessionId: PINNED_SESSION_ID, directory: '/workspace' }}>
                  <ChatColumnActionsContext.Provider value={{ pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} }}>
                    <div data-chat-column="pinned"><ChatInput /></div>
                  </ChatColumnActionsContext.Provider>
                </ChatColumnSessionContext.Provider>
              )}
            </SyncProvider>
          </I18nProvider>
        </ThemeSystemProvider>
      </RuntimeAPIContext.Provider>,
    );
  });
  await flushFrames();
  const content = container.querySelector<HTMLElement>('.cm-content');
  const view = content ? EditorView.findFromDOM(content) : null;
  if (!view) throw new Error('The composer editor did not mount');
  await act(async () => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: draftText } });
  });
  return { container, root, view };
};

const unmountComposer = async (composer: MountedComposer) => {
  await act(async () => composer.root.unmount());
  composer.container.remove();
};

/** Lets pending animation frames and their scheduled focus work run. */
const flushFrames = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

const keyEvent = (key: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });

const pressKey = async (target: Element, key: string, init: KeyboardEventInit = {}) => {
  await act(async () => {
    target.dispatchEvent(keyEvent(key, init));
  });
};

const planSwitch = 'Next message goes to Plan';
const planSelectedOnAuto = 'Selected agent: Plan';

const agentNotice = (container: Element): string | undefined => Array.from(container.querySelectorAll('[role="status"]'))
  .map((row) => row.textContent)
  .find((text) => text?.startsWith('Next message goes to') || text?.startsWith('Selected agent:')) ?? undefined;

const recordedAgent = (agent: string, id = SEARCH_SESSION_ID): Session => ({ ...streamedSession(1), id, agent });

test('the composer describes a pending pick and clears the notice when it matches the record', async () => {
  const composer = await mountComposer('');
  const store = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
  const selections = useSelectionStore.getState();
  const config = useConfigStore.getState();
  try {
    await act(async () => {
      store.setState({ session: [recordedAgent('build')] });
      useConfigStore.setState({ agents: [...config.agents, {
        id: 'review', name: 'review', displayName: 'Code Review', mode: 'primary', hidden: false,
        request: { settings: {}, headers: {}, body: {} }, permissions: [],
      }] });
      selections.pickSessionAgent(SEARCH_SESSION_ID, 'plan');
    });
    expect(agentNotice(composer.container)).toBe(planSwitch);

    await act(async () => { selections.pickSessionAgent(SEARCH_SESSION_ID, 'review'); });
    expect(agentNotice(composer.container)).toBe('Next message goes to Code Review');

    await act(async () => { selections.pickSessionAgent(SEARCH_SESSION_ID, 'build'); });
    expect(agentNotice(composer.container)).toBeUndefined();
  } finally {
    await unmountComposer(composer);
    selections.clearSessionSelections(SEARCH_SESSION_ID);
    useConfigStore.setState({ agents: config.agents });
  }
});

const withPendingPlanPick = async (check: (composer: MountedComposer) => Promise<void>) => {
  const composer = await mountComposer('');
  const config = useConfigStore.getState();
  const selections = useSelectionStore.getState();
  const store = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
  const { session_status } = store.getState();
  try {
    await act(async () => {
      store.setState({ session: [recordedAgent('build')], session_status: { [SEARCH_SESSION_ID]: { type: 'idle' } } });
    });
    await act(async () => { selections.pickSessionAgent(SEARCH_SESSION_ID, 'plan'); });
    expect(agentNotice(composer.container)).toBe(planSwitch);
    await check(composer);
  } finally {
    await unmountComposer(composer);
    store.setState({ session_status });
    selections.clearSessionSelections(SEARCH_SESSION_ID);
    useConfigStore.setState({
      currentProviderId: config.currentProviderId,
      currentModelId: config.currentModelId,
      currentAgentName: config.currentAgentName,
      agents: config.agents,
    });
  }
};

test('shell mode hides a pending agent switch', async () => {
  await withPendingPlanPick(async (composer) => {
    await pressKey(composer.view.contentDOM, '!');
    expect(agentNotice(composer.container)).toBeUndefined();
    await pressKey(composer.view.contentDOM, 'Escape');
    expect(agentNotice(composer.container)).toBe(planSwitch);
  });
});

test('Auto names the selected agent without promising where the next message goes', async () => {
  await withPendingPlanPick(async (composer) => {
    await act(async () => {
      useConfigStore.setState({ currentProviderId: AUTO_PROVIDER_ID, currentModelId: AUTO_MODEL_ID });
    });
    // Routing may still send the message to a category agent other than Plan.
    expect(agentNotice(composer.container)).toBe(planSelectedOnAuto);
    expect(composer.container.textContent).not.toContain('Next message');
  });
});

const replaceComposerText = (composer: MountedComposer, text: string) => act(async () => {
  composer.view.dispatch({ changes: { from: 0, to: composer.view.state.doc.length, insert: text } });
});

test('the queue notice describes a pending pick only when the follow-up carries it', async () => {
  await withPendingPlanPick(async (composer) => {
    const { followUpBehavior } = useMessageQueueStore.getState();
    const selections = useSelectionStore.getState();
    try {
      await act(async () => {
        useMessageQueueStore.setState({ followUpBehavior: 'queue' });
        useConfigStore.setState({ currentProviderId: 'fixture', currentModelId: 'fixture-model' });
        getSyncChildStores().ensureChild('/workspace', { bootstrap: false }).setState({
          session_status: { [SEARCH_SESSION_ID]: { type: 'busy' } },
        });
        selections.pickSessionAgent(SEARCH_SESSION_ID, 'review');
      });
      await replaceComposerText(composer, 'Follow-up question');
      expect(agentNotice(composer.container)).toBe('Next message goes to Review');

      await act(async () => { selections.pickSessionAgent(SEARCH_SESSION_ID, 'plan'); });
      expect(agentNotice(composer.container)).toBe(planSwitch);

      await act(async () => { useConfigStore.setState({ currentProviderId: '', currentModelId: '' }); });
      expect(agentNotice(composer.container)).toBeUndefined();

      await act(async () => {
        useConfigStore.setState({ currentProviderId: 'fixture', currentModelId: 'fixture-model', currentAgentName: 'plan' });
        selections.settleSessionAgentPick(SEARCH_SESSION_ID, 'plan');
      });
      expect(agentNotice(composer.container)).toBeUndefined();
    } finally {
      await act(async () => { useMessageQueueStore.setState({ followUpBehavior }); });
    }
  });
});

test('a local prompt command still shows the switch but an action does not', async () => {
  await withPendingPlanPick(async (composer) => {
    const { followUpBehavior } = useMessageQueueStore.getState();
    try {
      await act(async () => {
        useMessageQueueStore.setState({ followUpBehavior: 'queue' });
        useConfigStore.setState({ currentProviderId: 'fixture', currentModelId: 'fixture-model' });
        getSyncChildStores().ensureChild('/workspace', { bootstrap: false }).setState({
          session_status: { [SEARCH_SESSION_ID]: { type: 'busy' } },
        });
      });
      await replaceComposerText(composer, 'Follow-up question');
      expect(agentNotice(composer.container)).toBe(planSwitch);
      await replaceComposerText(composer, '/summary the next steps');
      expect(agentNotice(composer.container)).toBe(planSwitch);
      await replaceComposerText(composer, '/compact');
      expect(agentNotice(composer.container)).toBeUndefined();
      await replaceComposerText(composer, '/btw');
      expect(agentNotice(composer.container)).toBeUndefined();
    } finally {
      await act(async () => { useMessageQueueStore.setState({ followUpBehavior }); });
    }
  });
});

test('an existing BTW composer on Auto shows its own agent pick', async () => {
  await withPendingPlanPick(async (composer) => {
    const forkId = 'ses_btw_agent_notice';
    const store = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
    const selections = useSelectionStore.getState();
    try {
      await act(async () => {
        useConfigStore.setState({
          currentProviderId: AUTO_PROVIDER_ID, currentModelId: AUTO_MODEL_ID,
          agents: ['build', 'plan'].map((name) => ({
            id: name, name, displayName: '', mode: 'primary', hidden: false,
            request: { settings: {}, headers: {}, body: {} }, permissions: [],
          })),
        });
        selections.pickSessionAgent(SEARCH_SESSION_ID, 'review');
        selections.pickSessionAgent(forkId, 'plan');
        store.setState({ session: [
          { ...recordedAgent('build', forkId), metadata: { openchamber: { kind: 'btw', originalSessionID: SEARCH_SESSION_ID } } },
          { ...recordedAgent('build'), metadata: { openchamber: { btwSessionID: forkId } } },
        ] });
      });
      expect(agentNotice(composer.container)).toBe(planSelectedOnAuto);
      await act(async () => { selections.pickSessionAgent(forkId, 'build'); });
      expect(agentNotice(composer.container)).toBeUndefined();
    } finally {
      await act(async () => { store.setState({ session: [recordedAgent('build')] }); });
      selections.clearSessionSelections(forkId);
    }
  });
});

test('an agent picked in a pinned column only changes the notice in that column', async () => {
  const composer = await mountComposer('', { pinned: true });
  const selections = useSelectionStore.getState();
  try {
    await act(async () => {
      getSyncChildStores().ensureChild('/workspace', { bootstrap: false }).setState({
        session: [recordedAgent('build', PINNED_SESSION_ID), recordedAgent('build')],
      });
      selections.pickSessionAgent(PINNED_SESSION_ID, 'plan');
    });
    const pinned = composer.container.querySelector('[data-chat-column="pinned"]');
    if (!pinned) throw new Error('The pinned composer did not mount');
    expect(agentNotice(pinned)).toBe(planSwitch);
    for (const column of Array.from(composer.container.children)) {
      if (column !== pinned) expect(agentNotice(column)).toBeUndefined();
    }
  } finally {
    await unmountComposer(composer);
    selections.clearSessionSelections(PINNED_SESSION_ID);
  }
});

test('a pinned composer shows that sending its saved choice will switch the agent without a pick', async () => {
  const composer = await mountComposer('', { pinned: true });
  const selections = useSelectionStore.getState();
  try {
    await act(async () => {
      getSyncChildStores().ensureChild('/workspace', { bootstrap: false }).setState({
        session: [recordedAgent('build', PINNED_SESSION_ID), recordedAgent('build')],
      });
      selections.saveSessionAgentSelection(PINNED_SESSION_ID, 'plan');
    });
    expect(selections.getSessionAgentPick(PINNED_SESSION_ID)).toBeNull();
    const pinned = composer.container.querySelector('[data-chat-column="pinned"]');
    if (!pinned) throw new Error('The pinned composer did not mount');
    expect(agentNotice(pinned)).toBe(planSwitch);
  } finally {
    await unmountComposer(composer);
    selections.clearSessionSelections(PINNED_SESSION_ID);
  }
});

test('a newly opened session hides the old global agent until its selection is reconciled', async () => {
  const composer = await mountComposer('');
  const { currentAgentName } = useConfigStore.getState();
  const { hasHydrated } = useContextStore.getState();
  const selections = useSelectionStore.getState();
  try {
    await act(async () => {
      useContextStore.setState({ hasHydrated: false });
      selections.clearSessionSelections(SEARCH_SESSION_ID);
      useConfigStore.setState({ currentAgentName: 'plan' });
      getSyncChildStores().ensureChild('/workspace', { bootstrap: false }).setState({ session: [recordedAgent('build')] });
    });
    expect(useConfigStore.getState().currentAgentName).toBe('plan');
    expect(agentNotice(composer.container)).toBeUndefined();

    await act(async () => { useContextStore.setState({ hasHydrated: true }); });
    expect(useConfigStore.getState().currentAgentName).toBe('build');
    expect(agentNotice(composer.container)).toBeUndefined();

    await act(async () => { useConfigStore.getState().setAgent('plan', { keepModel: true }); });
    expect(selections.getSessionAgentPick(SEARCH_SESSION_ID)).toBeNull();
    expect(agentNotice(composer.container)).toBe(planSwitch);
  } finally {
    await unmountComposer(composer);
    selections.clearSessionSelections(SEARCH_SESSION_ID);
    useConfigStore.setState({ currentAgentName });
    useContextStore.setState({ hasHydrated });
  }
});

const openPromptHistorySearch = (composer: MountedComposer) => pressKey(composer.view.contentDOM, 'ArrowUp', { ctrlKey: true });

const searchInput = (composer: MountedComposer) => composer.container.querySelector<HTMLInputElement>('[data-prompt-history-search-input]');

/** Seeds the global bucket the composer reads for ordinary and searched recall; the newest entry is the last one. */
const seedGlobalHistory = (text: string) => {
  const identity = createInputHistoryIdentity(getRuntimeKey(), '/workspace', SEARCH_SESSION_ID);
  if (!identity) throw new Error('No input history identity for the test runtime');
  useInputHistoryStore.getState().applyScope('global');
  useInputHistoryStore.getState().appendSubmissions(identity, [{ text, attachmentKeys: [], restorableAttachments: [] }]);
};

test('Escape closes the history search and returns focus to the composer', async () => {
  const composer = await mountComposer('draft text');
  try {
    await openPromptHistorySearch(composer);
    const input = searchInput(composer);
    if (!input) throw new Error('The history search did not open');
    expect(document.activeElement === input).toBe(true);
    await pressKey(input, 'Escape');
    await flushFrames();
    expect(searchInput(composer) === null).toBe(true);
    expect(composer.view.hasFocus).toBe(true);
    expect(composer.view.state.doc.toString()).toBe('draft text');
  } finally {
    await unmountComposer(composer);
  }
});

test('reopening the history search before the closing focus frame runs keeps the new search focused', async () => {
  const composer = await mountComposer('draft text');
  try {
    await openPromptHistorySearch(composer);
    const first = searchInput(composer);
    if (!first) throw new Error('The history search did not open');
    // Synchronous act: both commits land before any timer, so the close's
    // deferred composer focus is still pending when the search reopens.
    act(() => { first.dispatchEvent(keyEvent('Escape')); });
    act(() => { composer.view.contentDOM.dispatchEvent(keyEvent('ArrowUp', { ctrlKey: true })); });
    const reopened = searchInput(composer);
    if (!reopened) throw new Error('The history search did not reopen');
    await flushFrames();
    // Identity checks, not toBe: a failing DOM-node diff prints the whole tree.
    expect(searchInput(composer) === reopened).toBe(true);
    expect(document.activeElement === reopened).toBe(true);
    expect(composer.view.state.doc.toString()).toBe('draft text');
  } finally {
    await unmountComposer(composer);
  }
});

test('reopening the history search after picking a prompt keeps the new search focused', async () => {
  seedGlobalHistory('older prompt');
  const composer = await mountComposer('');
  try {
    await openPromptHistorySearch(composer);
    const input = searchInput(composer);
    if (!input) throw new Error('The history search did not open');
    act(() => { input.dispatchEvent(keyEvent('Enter')); });
    expect(composer.view.state.doc.toString()).toBe('older prompt');
    // Reopen in the same synchronous turn as the pick, before its focus frame.
    act(() => { composer.view.contentDOM.dispatchEvent(keyEvent('ArrowUp', { ctrlKey: true })); });
    const reopened = searchInput(composer);
    if (!reopened) throw new Error('The history search did not reopen');
    await flushFrames();
    expect(searchInput(composer) === reopened).toBe(true);
    expect(document.activeElement === reopened).toBe(true);
    expect(composer.view.state.doc.toString()).toBe('older prompt');
  } finally {
    await unmountComposer(composer);
  }
});

test('a picked prompt with CRLF line breaks leaves the caret at the end of the editor text', async () => {
  seedGlobalHistory('first\r\nsecond');
  const composer = await mountComposer('');
  try {
    await openPromptHistorySearch(composer);
    const input = searchInput(composer);
    if (!input) throw new Error('The history search did not open');
    await pressKey(input, 'Enter');
    await flushFrames();
    const end = composer.view.state.doc.length;
    expect(composer.view.state.doc.toString()).toBe('first\nsecond');
    expect(composer.view.state.selection.main.head).toBe(end);
    expect(composer.view.state.selection.main.empty).toBe(true);
    expect(composer.view.hasFocus).toBe(true);
  } finally {
    await unmountComposer(composer);
  }
});

/** Types `text` one key at a time, each key a transaction of its own, as the keyboard does. */
const typeKeys = (view: CodeMirrorView, text: string) => {
  for (const char of text) {
    const end = view.state.doc.length;
    view.dispatch({ changes: { from: end, insert: char }, selection: { anchor: end + 1 }, userEvent: 'input.type' });
  }
};

test('Enter pressed right after the last key sends the whole text', async () => {
  const sent: string[] = [];
  const sendMessage = useSessionUIStore.getState().sendMessage;
  const config = useConfigStore.getState();
  useSessionUIStore.setState({ sendMessage: async (content: string) => { sent.push(content); } });
  useConfigStore.setState({ currentProviderId: 'provider', currentModelId: 'model' });
  const composer = await mountComposer('');
  try {
    // One synchronous turn: the keys and Enter all land before React renders.
    await act(async () => {
      typeKeys(composer.view, 'hello');
      composer.view.contentDOM.dispatchEvent(keyEvent('Enter'));
    });
    await flushFrames();
    expect(sent).toEqual(['hello']);
    expect(composer.view.state.doc.toString()).toBe('');
  } finally {
    await unmountComposer(composer);
    useSessionUIStore.setState({ sendMessage });
    useConfigStore.setState({ currentProviderId: config.currentProviderId, currentModelId: config.currentModelId });
  }
});

test('a stream blip without a health verdict still probes and sends the draft', async () => {
  const sent: string[] = [];
  const sendMessage = useSessionUIStore.getState().sendMessage;
  const config = useConfigStore.getState();
  let probes = 0;
  useSessionUIStore.setState({ sendMessage: async (content: string) => {
    await waitForConnectionOrThrow();
    sent.push(content);
  } });
  useConfigStore.setState({ currentProviderId: 'provider', currentModelId: 'model', isConnected: true, hasEverConnected: true, probeConnection: async () => { probes += 1; return true; } });
  const composer = await mountComposer('');
  const stopWatch = startConnectionRecoveryWatch();
  try {
    await act(async () => {
      useConfigStore.setState({ isConnected: false, connectionPhase: 'reconnecting' });
      typeKeys(composer.view, 'stream blip');
      composer.view.contentDOM.dispatchEvent(keyEvent('Enter'));
    });
    await flushFrames();
    expect(useServerAvailabilityStore.getState().unavailable).toBeNull();
    expect({ sent, probes }).toEqual({ sent: ['stream blip'], probes: 1 });
  } finally {
    stopWatch();
    await unmountComposer(composer);
    useSessionUIStore.setState({ sendMessage });
    useConfigStore.setState({ isConnected: config.isConnected, connectionPhase: config.connectionPhase, hasEverConnected: config.hasEverConnected, currentProviderId: config.currentProviderId, currentModelId: config.currentModelId, probeConnection: config.probeConnection });
  }
});

test('an outage blocks Enter and preserves the draft but the shared Stop path still aborts', async () => {
  const sent: string[] = [];
  const sendMessage = useSessionUIStore.getState().sendMessage;
  const config = useConfigStore.getState();
  const { followUpBehavior } = useMessageQueueStore.getState();
  const abort = spyOn(opencodeClient, 'abortSession').mockResolvedValue(true);
  useSessionUIStore.setState({ sendMessage: async (content: string) => { sent.push(content); } });
  useConfigStore.setState({ currentProviderId: 'provider', currentModelId: 'model' });
  const composer = await mountComposer('');
  const directory = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
  const { session_status } = directory.getState();
  try {
    await act(async () => {
      useMessageQueueStore.setState({ followUpBehavior: 'queue' });
      directory.setState({ session_status: { ...session_status, [SEARCH_SESSION_ID]: { type: 'busy' } } });
      typeKeys(composer.view, 'still here');
    });
    const action = (label: string) => composer.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    expect(action('Queue message')?.querySelector('use')?.getAttribute('href')).toBe('#oc-time');
    await act(async () => {
      useConfigStore.setState({ isConnected: false, connectionPhase: 'reconnecting' });
      useConnectionRecoveryStore.setState({ actionsUnavailable: true });
      composer.view.contentDOM.dispatchEvent(keyEvent('Enter'));
      await stopCurrentOperation(SEARCH_SESSION_ID);
    });
    await flushFrames();
    expect({ sent, aborts: abort.mock.calls.length }).toEqual({ sent: [], aborts: 1 });
    expect(composer.view.state.doc.toString()).toBe('still here');
    const reconnect = action('Reconnect to send');
    expect(reconnect?.disabled).toBe(true);
    expect(reconnect?.querySelector('use')?.getAttribute('href')).toBe('#oc-arrow-up');
    await act(async () => {
      useConfigStore.setState({ isConnected: true, connectionPhase: 'connected' });
      useConnectionRecoveryStore.setState({ actionsUnavailable: false });
      directory.setState({ session_status });
    });
    await flushFrames();
    expect(sent).toEqual([]);
    await act(async () => { composer.view.contentDOM.dispatchEvent(keyEvent('Enter')); });
    await flushFrames();
    expect(sent).toEqual(['still here']);
  } finally {
    await unmountComposer(composer);
    directory.setState({ session_status });
    abort.mockRestore();
    useMessageQueueStore.setState({ followUpBehavior });
    useConnectionRecoveryStore.setState({ actionsUnavailable: false });
    useSessionUIStore.setState({ sendMessage });
    useConfigStore.setState({ isConnected: config.isConnected, connectionPhase: config.connectionPhase, currentProviderId: config.currentProviderId, currentModelId: config.currentModelId });
  }
});

type PhoneFollowUp = {
  secondButton: () => string | undefined;
  tap: (label: string, msAfterLastTap?: number) => Promise<void>;
  aborts: () => number;
  dictations: () => number;
  type: (text: string) => Promise<void>;
  press: (key: string) => Promise<void>;
  setPhase: (type: 'busy' | 'idle') => Promise<void>;
  sent: { content: string; delivery: string | undefined }[];
  queued: string[];
};

let lastTapAt = 0;

const withPhoneFollowUp = async (
  { box, followUpBehavior = 'queue', draft = 'Focus on the tests' }: { box: 'closed' | 'open'; followUpBehavior?: 'queue' | 'steer'; draft?: string },
  check: (phone: PhoneFollowUp) => Promise<void>,
) => {
  const { sendMessage } = useSessionUIStore.getState();
  const config = useConfigStore.getState();
  const { isMobile } = useUIStore.getState();
  const previousBehavior = useMessageQueueStore.getState().followUpBehavior;
  const sent: PhoneFollowUp['sent'] = [];
  const queued: string[] = [];
  const add = spyOn(useMessageQueueStore.getState(), 'addToQueue').mockImplementation(async (_target, message) => { queued.push(message.content); });
  useSessionUIStore.setState({
    sendMessage: async (...args) => { sent.push({ content: args[0], delivery: args[9]?.delivery }); },
  });
  useConfigStore.setState({ currentProviderId: 'provider', currentModelId: 'model', isConnected: true, hasEverConnected: true });
  const viewport = { width: browser.innerWidth, height: browser.innerHeight };
  browser.happyDOM.setViewport({ width: 390, height: 844 });
  const abort = spyOn(opencodeClient, 'abortSession').mockResolvedValue(true);
  let dictations = 0;
  // Registered before the composer mounts, so the recorder never sees the request.
  const countDictation = (event: Event) => {
    event.stopImmediatePropagation();
    dictations += 1;
  };
  window.addEventListener('openchamber:dictation-toggle', countDictation);
  Object.defineProperty(browser.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.reject(new Error('no microphone')) } });
  Object.defineProperty(browser, 'AudioContext', { configurable: true, value: class {} });
  useConfigStore.setState({ dictationEnabled: true });
  const composer = await mountComposer(draft);
  const directory = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
  const { session_status } = directory.getState();
  const setPhase = (type: 'busy' | 'idle') => act(async () => {
    directory.setState({ session_status: { ...session_status, [SEARCH_SESSION_ID]: { type } } });
  });
  const editor = () => {
    const content = composer.container.querySelector<HTMLElement>('.cm-content');
    const view = content ? EditorView.findFromDOM(content) : null;
    if (!view) throw new Error('The phone composer is closed');
    return view;
  };
  const button = (label: string) => composer.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  try {
    await setPhase('busy');
    await act(async () => {
      useMessageQueueStore.setState({ followUpBehavior });
      // A hardware keyboard keeps the phone's box open without focus.
      if (box === 'open') observeNativeKeyboardHeight(50);
      useUIStore.setState({ isMobile: true });
    });
    await flushFrames();
    expect(composer.container.querySelector('.cm-content') !== null).toBe(box === 'open');
    await check({
      secondButton: () => composer.container.querySelector('.composer-alternate-send')?.getAttribute('aria-label') ?? undefined,
      tap: async (label, msAfterLastTap = 1000) => {
        const target = button(label);
        if (!target) throw new Error(`No "${label}" button to tap`);
        const click = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 300, clientY: 800, detail: 1 });
        lastTapAt += msAfterLastTap;
        Object.defineProperty(click, 'timeStamp', { value: lastTapAt });
        await act(async () => { target.dispatchEvent(click); });
        await flushFrames();
      },
      aborts: () => abort.mock.calls.length,
      dictations: () => dictations,
      type: (text) => act(async () => {
        const view = editor();
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      }),
      press: (key) => pressKey(editor().contentDOM, key),
      setPhase,
      sent,
      queued,
    });
  } finally {
    await unmountComposer(composer);
    observeNativeKeyboardHeight(0);
    browser.happyDOM.setViewport(viewport);
    useUIStore.setState({ isMobile });
    directory.setState({ session_status });
    add.mockRestore();
    abort.mockRestore();
    window.removeEventListener('openchamber:dictation-toggle', countDictation);
    Reflect.deleteProperty(browser.navigator, 'mediaDevices');
    Reflect.deleteProperty(browser, 'AudioContext');
    useMessageQueueStore.setState({ followUpBehavior: previousBehavior });
    useSessionUIStore.setState({ sendMessage });
    useConfigStore.setState({
      dictationEnabled: config.dictationEnabled,
      currentProviderId: config.currentProviderId, currentModelId: config.currentModelId,
      isConnected: config.isConnected, hasEverConnected: config.hasEverConnected,
    });
  }
};

for (const box of ['closed', 'open'] as const) {
  test(`the phone's second button in the ${box} box sends one draft the opposite way`, async () => {
    await withPhoneFollowUp({ box, followUpBehavior: 'queue' }, async (phone) => {
      expect(phone.secondButton()).toBe('Send now');
      await phone.tap('Send now');
      expect(phone).toMatchObject({ sent: [{ content: 'Focus on the tests', delivery: 'steer' }], queued: [] });
    });
    await withPhoneFollowUp({ box, followUpBehavior: 'steer' }, async (phone) => {
      expect(phone.secondButton()).toBe('Queue message');
      await phone.tap('Queue message');
      expect(phone).toMatchObject({ sent: [], queued: ['Focus on the tests'] });
    });
  });
}

for (const box of ['closed', 'open'] as const) {
  for (const send of ['Queue message', 'Send now']) {
    test(`a double tap on "${send}" in the ${box} box sends once and leaves Stop and the microphone alone`, async () => {
      await withPhoneFollowUp({ box }, async (phone) => {
        await phone.tap(send);
        expect(phone.sent.length + phone.queued.length).toBe(1);
        await phone.tap('Stop generating', 150);
        await phone.tap('Start dictation', 150);
        expect([phone.aborts(), phone.dictations()]).toEqual([0, 0]);

        await phone.tap('Stop generating');
        await phone.tap('Start dictation');
        expect([phone.aborts(), phone.dictations()]).toEqual([1, 1]);
      });
    });
  }
}

for (const box of ['closed', 'open'] as const) {
  test(`a tap that reaches the ${box} box just after the turn ended does not start dictation`, async () => {
    await withPhoneFollowUp({ box }, async (phone) => {
      const place = { x: 282, y: 782, left: 282, top: 782, right: 318, bottom: 818, width: 36, height: 36, toJSON: () => '' };
      const second = document.querySelector<HTMLElement>('.composer-alternate-send');
      if (!second) throw new Error('No second button');
      second.getBoundingClientRect = () => place;
      const endedAt = performance.now();
      await phone.setPhase('idle');
      expect(phone.secondButton()).toBeUndefined();

      lastTapAt = endedAt;
      await phone.tap('Start dictation', 200);
      expect(phone.dictations()).toBe(0);
      await phone.tap('Start dictation', 5000);
      expect(phone.dictations()).toBe(1);
      expect(phone).toMatchObject({ sent: [], queued: [] });
    });
  });
}

test('on desktop a click on Stop right after sending stops the run', async () => {
  await withPhoneFollowUp({ box: 'open' }, async (composer) => {
    await act(async () => { useUIStore.setState({ isMobile: false }); });
    await composer.tap('Queue message');
    expect(composer.queued).toEqual(['Focus on the tests']);
    await composer.tap('Stop generating', 150);
    expect(composer.aborts()).toBe(1);
  });
});

test('the second button shows only for text that could be queued or steered', async () => {
  const { guests } = useGuestsStore.getState();
  try {
    await withPhoneFollowUp({ box: 'open' }, async (phone) => {
      // Mounting the composer loads the extension catalog, so the extension joins after that.
      await act(async () => {
        useGuestsStore.setState({ guests: [{
          id: 'desk', name: 'Desk', icon: 'window', entry: 'panel.html', capabilities: { requested: [], granted: [] }, commands: [{ name: 'task' }],
        }] });
      });
      const shownFor: string[] = [];
      for (const text of ['/compact', '/summary the plan', '/btw why', '/task a bug', '']) {
        await phone.type(text);
        if (phone.secondButton()) shownFor.push(text);
        await phone.type('Focus on the tests');
        expect(phone.secondButton()).toBe('Send now');
      }
      await phone.type('');
      await phone.press('!');
      await phone.type('bun test');
      if (phone.secondButton()) shownFor.push('! bun test');
      expect(shownFor).toEqual([]);
    });
  } finally {
    useGuestsStore.setState({ guests });
  }
});

test('the second button shows only while the session could take the draft either way', async () => {
  await withPhoneFollowUp({ box: 'open' }, async (phone) => {
    const run: AutoReviewRun = {
      originalSessionID: SEARCH_SESSION_ID, reviewSessionID: 'ses_reviewer', directory: '/workspace',
      status: 'running', step: 'review', round: 1, maxRounds: 3, startedAt: 1, updatedAt: 1,
    };
    const { bySession } = useGlobalBlockingRequestsStore.getState();
    const moments: [string, () => void, () => void][] = [
      ['on desktop', () => useUIStore.setState({ isMobile: false }), () => useUIStore.setState({ isMobile: true })],
      ['during auto review',
        () => useAutoReviewStore.setState({ runs: { [`\n${SEARCH_SESSION_ID}`]: run } }),
        () => useAutoReviewStore.setState({ runs: {} })],
      ['while the first send is pending',
        () => useSessionUIStore.setState({ pendingDraftSends: new Map([[SEARCH_SESSION_ID, { draftId: 1, sessionCreated: true }]]) }),
        () => useSessionUIStore.setState({ pendingDraftSends: new Map() })],
      ['while a page waits for an answer',
        () => useGlobalBlockingRequestsStore.setState({ bySession: new Map([[SEARCH_SESSION_ID, {
          directory: '/workspace', permissions: [], forms: [], pages: [{ id: 'page', sessionID: SEARCH_SESSION_ID, title: 'Pick' }],
        }]]) }),
        () => useGlobalBlockingRequestsStore.setState({ bySession })],
      ['offline',
        () => useConnectionRecoveryStore.setState({ actionsUnavailable: true }),
        () => useConnectionRecoveryStore.setState({ actionsUnavailable: false })],
    ];
    const shown: string[] = [];
    for (const [name, enter, leave] of moments) {
      await act(async () => { enter(); });
      if (phone.secondButton()) shown.push(name);
      await act(async () => { leave(); });
      expect([name, phone.secondButton()]).toEqual([name, 'Send now']);
    }

    await phone.setPhase('idle');
    if (phone.secondButton()) shown.push('while the agent is idle');
    await phone.setPhase('busy');
    expect(phone.secondButton()).toBe('Send now');

    await act(async () => { useBtwStore.getState().setPanelState(SEARCH_SESSION_ID, { pending: true, collapsed: false }); });
    try {
      await phone.type('What does this file do?');
      if (phone.secondButton()) shown.push('in a BTW question');
    } finally {
      await act(async () => { useBtwStore.getState().clearPanelState(SEARCH_SESSION_ID); });
    }
    expect(shown).toEqual([]);
  });
});

test('a /btw question and a pinned comment recognize the snippets of the directory they send from', async () => {
  const { useSnippetsStore } = await import('@/stores/useSnippetsStore');
  const { CommentTextEditor } = await import('@/components/comments/CommentTextEditor');
  const { useCommentImagePaste } = await import('@/components/comments/useCommentImagePaste');
  const { useInputStore } = await import('@/sync/input-store');
  const snippetsOf = (name: string) => [{ name, content: 'body', aliases: [], description: '', filePath: '', source: 'project' as const }];
  const lists = { '/workspace': snippetsOf('mainonly'), '/side': snippetsOf('sideonly') };
  const previous = useSnippetsStore.getState();
  useSnippetsStore.setState({
    loadSnippets: async () => true,
    snippets: lists['/workspace'],
    snippetsByDirectory: Object.fromEntries(Object.entries(lists).map(([directory, list]) => [`${getRuntimeKey()}\0${directory}`, list])),
  });
  const text = '#mainonly #sideonly';
  const CommentProbe = () => (
    <CommentTextEditor value={text} onChange={() => undefined} onSubmit={() => undefined} onCancel={() => undefined}
      imagePaste={useCommentImagePaste()} placeholder="Comment" />
  );
  const highlighted = (scope: ParentNode) => [...new Set(Array.from(scope.querySelectorAll('.cm-line span'), (mark) => mark.textContent))];

  const composer = await mountComposer(text);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const commentRoot = createRoot(host);
  try {
    expect(highlighted(composer.container)).toEqual(['mainonly']);
    const store = getSyncChildStores().ensureChild('/workspace', { bootstrap: false });
    await act(async () => {
      store.setState({ session: [
        { ...streamedSession(1), id: SEARCH_SESSION_ID, metadata: { openchamber: { btwSessionID: 'ses_side' } } },
        { ...streamedSession(1), id: 'ses_side', directory: '/side' },
      ] });
    });
    await replaceComposerText(composer, text);
    expect(highlighted(composer.container)).toEqual(['sideonly']);
    expect(useInputStore.getState().composerAddress?.snippetDirectory).toBe('/side');

    await act(async () => { store.setState({ session: [recordedAgent('build')] }); });
    expect(useInputStore.getState().composerAddress?.snippetDirectory).toBe('/workspace');
    await act(async () => {
      commentRoot.render(
        <I18nProvider>
          <div id="main-comment"><CommentProbe /></div>
          <ChatColumnSessionContext.Provider value={{ sessionId: PINNED_SESSION_ID, directory: '/side' }}>
            <ChatColumnActionsContext.Provider value={{ pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} }}>
              <div id="pinned-comment"><CommentProbe /></div>
            </ChatColumnActionsContext.Provider>
          </ChatColumnSessionContext.Provider>
        </I18nProvider>,
      );
    });
    expect(highlighted(host.querySelector('#main-comment')!)).toEqual(['mainonly']);
    expect(highlighted(host.querySelector('#pinned-comment')!)).toEqual(['sideonly']);
  } finally {
    await act(async () => commentRoot.unmount());
    host.remove();
    await unmountComposer(composer);
    useSnippetsStore.setState({ loadSnippets: previous.loadSnippets, snippets: previous.snippets, snippetsByDirectory: previous.snippetsByDirectory });
  }
});
