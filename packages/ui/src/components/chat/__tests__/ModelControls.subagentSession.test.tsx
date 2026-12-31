import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { getThemeById } from '@/lib/theme/themes';
import type { Agent, AssistantMessage, Part, Session, UserMessage } from '@/lib/opencode/model';
import type { ProviderWithModelList } from '@/stores/config/types';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useContextStore } from '@/stores/contextStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { SyncContext, SyncRuntimeContext, type SyncRuntime } from '@/sync/sync-runtime-context';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { opencodeClient } from '@/lib/opencode/client';
import { ModelControls } from '../ModelControls';
import { usePinnedComposerSelection } from '../pinnedComposerSelection';
import { I18nProvider } from '@/lib/i18n';

const SidePanelModelControls = ({ sessionId, directory }: { sessionId: string; directory: string }) => {
  const selection = usePinnedComposerSelection({ enabled: true, sessionId, directory });
  return selection ? <ModelControls selection={selection} sessionId={sessionId} /> : null;
};

const DIR = '/workspace/project';
const PARENT_ID = 'parent-1';
const CHILD_ID = 'child-1';
const PROVIDER_ID = 'p';
const MODEL_A = 'model-a';
const MODEL_B = 'model-b';
const CUSTOM_AGENT = 'my-sub';

const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };

// SAFETY: catalog fixtures carry only the fields the picker and metadata projection read.
const makeCatalogModel = (id: string): ProviderWithModelList['models'][number] => ({
  id,
  modelID: id,
  name: id,
  providerID: PROVIDER_ID,
  cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }],
  limit: { context: 128000, output: 8192 },
  capabilities: { tools: true, input: ['text'], output: ['text'] },
  variants: [{ id: 'high', settings: {} }],
} as ProviderWithModelList['models'][number]);
const modelA = makeCatalogModel(MODEL_A);
const modelB = makeCatalogModel(MODEL_B);
// SAFETY: the fixture supplies the provider fields this test's selectors touch.
const provider = { id: PROVIDER_ID, name: 'P', models: [modelA, modelB] } as ProviderWithModelList;

// SAFETY: agent fixtures carry the catalog fields agent lookup and label resolution read.
const primaryAgent = {
  id: 'build', name: 'build', displayName: 'Build', mode: 'primary', hidden: false,
  request: { settings: {}, headers: {}, body: {} }, permissions: [],
} as Agent;
// SAFETY: custom subagent fixture has no pinned model, matching the inheritance scenario.
const customSubAgent = {
  id: CUSTOM_AGENT, name: CUSTOM_AGENT, displayName: 'My Sub', mode: 'subagent', hidden: false,
  request: { settings: {}, headers: {}, body: {} }, permissions: [],
} as Agent;

const makeSession = (id: string, extra: Partial<Session> = {}): Session => ({
  id,
  projectID: 'project-1',
  directory: DIR,
  title: id,
  cost: 0,
  tokens,
  agent: 'build',
  time: { created: 1, updated: 1 },
  ...extra,
});

const userMsg = (sessionID: string, id: string): UserMessage => ({
  id, sessionID, role: 'user', time: { created: 1 },
});

const assistantMsg = (sessionID: string, id: string, modelID: string): AssistantMessage => ({
  id, sessionID, role: 'assistant', agent: CUSTOM_AGENT, providerID: PROVIDER_ID, modelID, time: { created: 2 },
});

const textPart = (sessionID: string, messageID: string, id: string): Part => ({
  id, sessionID, messageID, type: 'text', text: 'working on it',
});

let domWindow: Window | null = null;
let savedGlobals: Map<string, PropertyDescriptor | undefined> = new Map();
let childStores: ChildStoreManager;
let loader: SessionMessageLoader;
let spies: Array<{ mockRestore: () => void }> = [];

const restoreGlobals = () => {
  for (const [name, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  savedGlobals = new Map();
};

const setGlobalSessions = (sessions: Session[]) => {
  useGlobalSessionsStore.setState({ entityById: new Map(sessions.map((session) => [session.id, session])) });
};

const putMessages = (sessionID: string, messages: Array<UserMessage | AssistantMessage>, parts: Record<string, Part[]> = {}) => {
  const store = childStores.getChild(DIR)!;
  store.setState((state) => ({
    message: { ...state.message, [sessionID]: messages },
    part: { ...state.part, ...parts },
  }));
};

beforeEach(() => {
  savedGlobals = new Map(['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'HTMLIFrameElement', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'].map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  ));
  domWindow = new Window({ url: 'http://localhost' });
  const values = new Map<string, unknown>([
    ['window', domWindow],
    ['document', domWindow.document],
    ['navigator', domWindow.navigator],
    ['Node', domWindow.Node],
    ['Element', domWindow.Element],
    ['HTMLElement', domWindow.HTMLElement],
    ['HTMLIFrameElement', domWindow.HTMLIFrameElement],
    ['localStorage', domWindow.localStorage],
    ['requestAnimationFrame', (cb: FrameRequestCallback) => domWindow!.requestAnimationFrame(cb)],
    ['cancelAnimationFrame', (id: Parameters<Window['cancelAnimationFrame']>[0]) => domWindow!.cancelAnimationFrame(id)],
    ['IS_REACT_ACT_ENVIRONMENT', true],
  ]);
  for (const [name, value] of values) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }

  childStores = new ChildStoreManager();
  childStores.configure({ onBootstrap: async () => undefined });
  const dirStore = childStores.ensureChild(DIR, { bootstrap: false });
  dirStore.setState({ status: 'complete', session: [] });
  loader = new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey: getRuntimeKey() });
  spies.push(spyOn(loader, 'coversHistory').mockReturnValue(true));

  useSelectionStore.setState({
    sessionModelSelections: new Map(),
    sessionAgentSelections: new Map(),
    sessionPickedAgents: new Map(),
    sessionPickedModels: new Map(),
    sessionFollowedAgents: new Map(),
    sessionFollowedModels: new Map(),
    sessionAgentModelSelections: new Map(),
    agentModelVariantSelections: new Map(),
  });
  useContextStore.setState({ hasHydrated: true });
  useUIStore.setState({ isMobile: false, isModelSelectorOpen: false });
  useSessionUIStore.setState({ currentSessionId: PARENT_ID, currentSessionDirectory: DIR });
  useConfigStore.setState({
    providers: [provider],
    agents: [primaryAgent, customSubAgent],
    providersLoaded: true,
    agentsLoaded: true,
    currentProviderId: PROVIDER_ID,
    currentModelId: MODEL_A,
    currentAgentName: 'build',
    currentVariant: undefined,
    currentVariantSelection: { override: undefined, inherited: undefined },
    selectionSource: 'manual',
    settingsDefaultsLoaded: true,
    settingsDefaultModel: undefined,
    settingsDefaultVariant: undefined,
  });
});

afterEach(async () => {
  spies.forEach((spy) => spy.mockRestore());
  spies = [];
  childStores.disposeAll();
  setGlobalSessions([]);
  useGlobalSessionsStore.setState({ entityById: new Map() });
  useContextStore.setState({ hasHydrated: false });
  restoreGlobals();
  domWindow = null;
});

const mountSelector = async (mode: 'main' | 'side-panel' = 'main') => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const theme = getThemeById('openchamber-dark')!;
  const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
    themeMode: 'dark', lightThemeId: 'openchamber-light', darkThemeId: 'openchamber-dark',
    setTheme: () => undefined, setThemeMode: () => undefined,
    setLightThemePreference: () => undefined, setDarkThemePreference: () => undefined,
    reloadCustomThemes: async () => undefined, importTheme: async () => theme, deleteImportedTheme: async () => undefined,
  };
  const runtime: SyncRuntime = {
    childStores,
    messageLoader: loader,
    runtimeKey: getRuntimeKey(),
    sdk: OpenCode.make({ baseUrl: 'https://sync.test', fetch: async () => new Response('{}') }),
    currentDirectory: { get: () => DIR, subscribe: () => () => undefined },
  };

  // SAFETY: these tests open no native dialogs or runtime windows; closed controls read runtime.isVSCode only.
  const runtimeApis = { runtime: { isVSCode: false } } as RuntimeAPIs;

  await act(async () => root.render(
    <RuntimeAPIContext.Provider value={runtimeApis}>
      <SyncRuntimeContext.Provider value={runtime}>
        <SyncContext.Provider value={{ ...runtime, directory: DIR }}>
          <ThemeSystemContext.Provider value={themeContext}>
            <I18nProvider>
              {mode === 'side-panel'
                ? <SidePanelModelControls sessionId={CHILD_ID} directory={DIR} />
                : <ModelControls />}
            </I18nProvider>
          </ThemeSystemContext.Provider>
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </RuntimeAPIContext.Provider>,
  ));

  return {
    label: () => container.querySelector('.model-controls__model-trigger')?.textContent?.trim() ?? '',
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
};

const selectSession = async (sessionId: string | null) => {
  await act(async () => {
    useSessionUIStore.setState({
      currentSessionId: sessionId,
      currentSessionDirectory: sessionId ? DIR : null,
    });
  });
};

describe('ModelControls on a running subagent session (issue #9933)', () => {
  test('shows the model from a child session record held only in the global session store', async () => {
    const child = makeSession(CHILD_ID, {
      parentID: PARENT_ID,
      agent: CUSTOM_AGENT,
      model: { providerID: PROVIDER_ID, id: MODEL_B, variant: 'high' },
    });
    setGlobalSessions([child]);
    spies.push(spyOn(opencodeClient, 'getSession').mockResolvedValue(child));
    putMessages(CHILD_ID, [userMsg(CHILD_ID, 'u1')]);

    const m = await mountSelector();
    try {
      expect(m.label()).toContain(MODEL_A);
      await selectSession(CHILD_ID);

      expect(useConfigStore.getState().currentModelId).toBe(MODEL_B);
      expect(m.label()).toContain(MODEL_B);
    } finally {
      await m.cleanup();
    }
  });

  test('follows a later model update on a global-only child record', async () => {
    const child = makeSession(CHILD_ID, {
      parentID: PARENT_ID,
      agent: CUSTOM_AGENT,
      model: { providerID: PROVIDER_ID, id: MODEL_B },
    });
    setGlobalSessions([child]);
    spies.push(spyOn(opencodeClient, 'getSession').mockResolvedValue(child));
    putMessages(CHILD_ID, [userMsg(CHILD_ID, 'u1')]);

    const m = await mountSelector();
    try {
      await selectSession(CHILD_ID);
      expect(m.label()).toContain(MODEL_B);

      await act(async () => {
        setGlobalSessions([makeSession(CHILD_ID, {
          parentID: PARENT_ID,
          agent: CUSTOM_AGENT,
          model: { providerID: PROVIDER_ID, id: MODEL_A },
          time: { created: 1, updated: 5 },
        })]);
      });
      expect(m.label()).toContain(MODEL_A);
    } finally {
      await m.cleanup();
    }
  });

  test('does not latch onto the parent model when the record model is missing and the subagent reply runs on another model', async () => {
    // Record has no agent and no model yet, so the record-follow effect cannot align the
    // agent first; the saved-selections restore path is what switches to CUSTOM_AGENT.
    const child = makeSession(CHILD_ID, { parentID: PARENT_ID, agent: undefined, model: undefined });
    childStores.getChild(DIR)!.setState({ session: [child] });
    setGlobalSessions([child]);
    useSelectionStore.setState({
      sessionAgentSelections: new Map([[CHILD_ID, CUSTOM_AGENT]]),
    });
    putMessages(CHILD_ID, [userMsg(CHILD_ID, 'u1')]);

    const m = await mountSelector();
    try {
      await selectSession(CHILD_ID);
      expect(useSelectionStore.getState().getSessionModelSelection(CHILD_ID)).toBeNull();

      await act(async () => {
        putMessages(CHILD_ID, [
          userMsg(CHILD_ID, 'u1'),
          assistantMsg(CHILD_ID, 'a1', MODEL_B),
        ], {
          a1: [textPart(CHILD_ID, 'a1', 'p1')],
        });
      });

      expect(useConfigStore.getState().currentModelId).toBe(MODEL_B);
      expect(m.label()).toContain(MODEL_B);
      expect(useSelectionStore.getState().getSessionModelSelection(CHILD_ID)).toEqual({ providerId: PROVIDER_ID, modelId: MODEL_B });
    } finally {
      await m.cleanup();
    }
  });

  test('still keeps an unsent model pick made by the user over the child session record model', async () => {
    const child = makeSession(CHILD_ID, {
      parentID: PARENT_ID,
      agent: CUSTOM_AGENT,
      model: { providerID: PROVIDER_ID, id: MODEL_B },
    });
    childStores.getChild(DIR)!.setState({ session: [child] });
    setGlobalSessions([child]);
    putMessages(CHILD_ID, [userMsg(CHILD_ID, 'u1')]);

    const m = await mountSelector();
    try {
      await selectSession(CHILD_ID);
      expect(useConfigStore.getState().currentModelId).toBe(MODEL_B);

      await act(async () => {
        useConfigStore.getState().setModel(MODEL_A);
        useSelectionStore.getState().saveSessionModelSelection(CHILD_ID, PROVIDER_ID, MODEL_A);
        useSelectionStore.getState().saveAgentModelForSession(CHILD_ID, CUSTOM_AGENT, PROVIDER_ID, MODEL_A);
        useSelectionStore.getState().pickSessionModel(CHILD_ID, PROVIDER_ID, MODEL_A);
      });
      await selectSession(null);
      await selectSession(CHILD_ID);

      expect(useConfigStore.getState().currentModelId).toBe(MODEL_A);
      expect(m.label()).toContain(MODEL_A);
    } finally {
      await m.cleanup();
    }
  });

  test('side-panel controlled selector shows a windowed-only child model while running instead of placeholder', async () => {
    const child = makeSession(CHILD_ID, {
      parentID: PARENT_ID,
      agent: CUSTOM_AGENT,
      model: { providerID: PROVIDER_ID, id: MODEL_B },
    });
    setGlobalSessions([child]);
    // Child row is held only in global index, not in the directory store session list.
    childStores.getChild(DIR)!.setState({ session: [makeSession(PARENT_ID)] });
    spies.push(spyOn(opencodeClient, 'getSession').mockResolvedValue(child));
    putMessages(CHILD_ID, [userMsg(CHILD_ID, 'u1')]);
    // Global composer on parent model A with manual source; side panel must not use it.
    useConfigStore.setState({ currentModelId: MODEL_A, selectionSource: 'manual' });

    const m = await mountSelector('side-panel');
    try {
      expect(m.label()).toContain(MODEL_B);
      expect(m.label()).not.toContain('Select model');
      // Unsent side-panel picks still outrank the record.
      await act(async () => {
        useSelectionStore.getState().pickSessionModel(CHILD_ID, PROVIDER_ID, MODEL_A);
      });
      expect(m.label()).toContain(MODEL_A);
    } finally {
      await m.cleanup();
    }
  });
});
