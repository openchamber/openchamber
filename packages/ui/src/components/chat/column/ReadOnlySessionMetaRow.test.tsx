import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { I18nProvider } from '@/lib/i18n';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { Agent, AssistantMessage, Session } from '@/lib/opencode/model';
import type { ProviderWithModelList } from '@/stores/config/types';
import { createEmptyDirectoryScopedConfig } from '@/stores/config/directorySnapshots';
import { useConfigStore } from '@/stores/useConfigStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGitStore } from '@/stores/useGitStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { SyncRuntimeContext, type OpenCodeClient, type SyncRuntime } from '@/sync/sync-runtime-context';
import { ChatColumnActionsContext, type ChatColumnActions } from '../chatColumnSession';
import { ReadOnlySessionMetaRow } from './ReadOnlySessionMetaRow';

const makeSession = (overrides: Partial<Session> & { id: string; directory: string }): Session => ({
  projectID: 'proj-api',
  title: overrides.id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...overrides,
});

const makeGitEntry = (current: string) => ({
  isGitRepo: true,
  repoUnreadable: null,
  status: { current, tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: 0,
  lastStatusFetch: 0,
  lastStatusChange: 0,
  lastLogFetch: 0,
  lastBranchesFetch: 0,
  lastIdentityFetch: 0,
  logMaxCount: 25,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: false,
  isLoadingLog: false,
  isLoadingBranches: false,
  isLoadingIdentity: false,
});

const providersFixture: ProviderWithModelList[] = [{
  id: 'anthropic',
  name: 'Anthropic',
  activation: 'enabled',
  package: '@ai-sdk/anthropic',
  models: [
    {
      id: 'claude-sonnet',
      modelID: 'claude-sonnet',
      providerID: 'anthropic',
      name: 'Claude Sonnet',
      variants: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }],
      capabilities: { tools: true, input: ['text'], output: ['text'] },
      time: { released: 0 },
      cost: [],
      limit: { context: 200_000, output: 8_000 },
      status: 'active',
      enabled: true,
    },
    {
      id: 'claude-haiku',
      modelID: 'claude-haiku',
      providerID: 'anthropic',
      name: 'Claude Haiku',
      variants: [],
      capabilities: { tools: true, input: ['text'], output: ['text'] },
      time: { released: 0 },
      cost: [],
      limit: { context: 200_000, output: 8_000 },
      status: 'active',
      enabled: true,
    },
  ],
}];

describe('ReadOnlySessionMetaRow', () => {
  let dom: Window;
  let root: Root;
  let host: HTMLElement;
  let runtime: SyncRuntime;
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const initialConfig = useConfigStore.getState();
  const initialDirectory = useDirectoryStore.getState();
  const initialGit = useGitStore.getState();
  const initialSessionUI = useSessionUIStore.getState();

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost' });
    const globals = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      Node: dom.Node,
      Element: dom.Element,
      HTMLElement: dom.HTMLElement,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
      originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);

    const childStores = new ChildStoreManager();
    // SAFETY: tests exercise only store readers and click handlers; no SDK call runs.
    const sdk = {} as OpenCodeClient;
    setSyncRefs(sdk, childStores, '/wt/feature');
    runtime = {
      runtimeKey: 'server-test',
      sdk,
      childStores,
      messageLoader: new SessionMessageLoader(childStores, {
        sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) },
        runtimeKey: 'server-test',
      }),
      currentDirectory: { get: () => '/wt/feature', subscribe: () => () => undefined },
    };
    useConfigStore.setState({ providers: providersFixture });
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    useSessionUIStore.setState({
      worktreeMetadata: new Map(),
      availableWorktreesByProject: new Map(),
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useConfigStore.setState(initialConfig, true);
    useDirectoryStore.setState(initialDirectory, true);
    useGitStore.setState(initialGit, true);
    useSessionUIStore.setState(initialSessionUI, true);
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    originals.clear();
    void dom.happyDOM.close();
  });

  const renderRow = async (
    props: React.ComponentProps<typeof ReadOnlySessionMetaRow>,
    opened: Array<{ id: string; directory: string | null }> = [],
    runtimeApis: RuntimeAPIs | null = null,
  ) => {
    const actions: ChatColumnActions = {
      pinned: false,
      openSession: (id, directory) => opened.push({ id, directory }),
      openTimelineDialog: () => undefined,
      focusInput: () => undefined,
    };
    await act(async () => {
      root.render(
        <I18nProvider>
          <RuntimeAPIContext.Provider value={runtimeApis}>
            <SyncRuntimeContext.Provider value={runtime}>
              <ChatColumnActionsContext.Provider value={actions}>
                <ReadOnlySessionMetaRow {...props} />
              </ChatColumnActionsContext.Provider>
            </SyncRuntimeContext.Provider>
          </RuntimeAPIContext.Provider>
        </I18nProvider>,
      );
    });
  };

  test('renders agent, model, effort, worktree branch, and a clickable lead link for a read-only child session', async () => {
    const lead = makeSession({ id: 'ses_lead', directory: '/repo', title: 'Billing history lead' });
    const child = makeSession({
      id: 'ses_child',
      parentID: lead.id,
      directory: '/wt/feature',
      title: 'Implement billing worker',
      agent: 'orchestrator',
      model: { providerID: 'anthropic', id: 'claude-sonnet', variant: 'high' },
      metadata: { openchamber: { kind: 'operator-child', parentID: lead.id } },
    });
    runtime.childStores.ensureChild('/repo', { bootstrap: false }).setState({ session: [lead] });
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [child] });
    useSessionUIStore.setState({
      availableWorktreesByProject: new Map([
        ['/repo', [{ path: '/wt/feature', projectDirectory: '/repo', branch: 'feature/billing-history', label: 'feature/billing-history' }]],
      ]),
    });

    const opened: Array<{ id: string; directory: string | null }> = [];
    await renderRow({ sessionId: child.id, directory: '/wt/feature', folderInBanner: false, archivedSpace: false }, opened);

    const row = host.querySelector('[data-readonly-session-meta]');
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain('orchestrator');
    expect(row?.textContent).toContain('Claude Sonnet');
    expect(row?.textContent).toContain('high');
    expect(row?.textContent).toContain('feature/billing-history');
    expect(row?.textContent).toContain('Billing history lead');

    const parentButton = row?.querySelector<HTMLButtonElement>('button');
    expect(parentButton).not.toBeNull();
    await act(async () => parentButton?.click());
    expect(opened).toEqual([{ id: lead.id, directory: '/repo' }]);
  });

  test('names the agent through the catalog of the child session folder', async () => {
    const agent: Agent = {
      id: 'build', name: 'build', displayName: 'Race Engineer', native: true, mode: 'subagent', hidden: false,
      request: { settings: {}, headers: {}, body: {} }, permissions: [],
    };
    const child = makeSession({ id: 'ses_child', parentID: 'ses_lead', directory: '/wt/feature', agent: 'build' });
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [child] });
    const { directoryScoped } = useConfigStore.getState();
    useConfigStore.setState({ directoryScoped: { '/wt/feature': createEmptyDirectoryScopedConfig([], [agent]) } });
    try {
      await renderRow({ sessionId: child.id, directory: '/wt/feature', folderInBanner: false, archivedSpace: false });
      const row = host.querySelector('[data-readonly-session-meta]');
      expect(row?.textContent).toContain('Race Engineer');
      expect(row?.querySelector('span')?.getAttribute('title')).toContain('Race Engineer');
    } finally {
      useConfigStore.setState({ directoryScoped });
    }
  });

  test('links to a lead known only from the global index while its folder is unopened', async () => {
    const lead = makeSession({ id: 'ses_lead', directory: '/repo', title: 'Unopened lead' });
    const child = makeSession({ id: 'ses_child', parentID: lead.id, directory: '/wt/feature', agent: 'build' });
    useGlobalSessionsStore.getState().applySnapshot([lead], []);
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [child] });

    const opened: Array<{ id: string; directory: string | null }> = [];
    await renderRow({ sessionId: child.id, directory: '/wt/feature', folderInBanner: false, archivedSpace: false }, opened);

    const parentButton = host.querySelector<HTMLButtonElement>('[data-readonly-session-meta] button');
    expect(parentButton?.textContent).toContain('Unopened lead');
    await act(async () => parentButton?.click());
    expect(opened).toEqual([{ id: lead.id, directory: '/repo' }]);
    expect(runtime.childStores.getChild('/repo')).toBeUndefined();
  });

  test('falls back to the last assistant message when session agent or model is absent, and omits effort for models without variants', async () => {
    const child = makeSession({
      id: 'ses_child',
      parentID: 'ses_lead',
      directory: '/wt/feature',
    });
    const assistantMsg: AssistantMessage = {
      id: 'msg_1',
      sessionID: child.id,
      role: 'assistant',
      time: { created: 10 },
      agent: 'explore',
      providerID: 'anthropic',
      modelID: 'claude-haiku',
    };
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({
      session: [child],
      message: { [child.id]: [assistantMsg] },
    });

    await renderRow({ sessionId: child.id, directory: '/wt/feature', folderInBanner: false, archivedSpace: false });

    const text = host.querySelector('[data-readonly-session-meta]')?.textContent ?? '';
    expect(text).toContain('explore');
    expect(text).toContain('Claude Haiku');
    expect(text).not.toContain('default');
  });

  test('hides stale worktree branch on detached HEAD and omits branch when folderInBanner or archivedSpace is set', async () => {
    const child = makeSession({
      id: 'ses_child',
      parentID: 'ses_lead',
      directory: '/wt/feature',
      agent: 'build',
      model: { providerID: 'anthropic', id: 'claude-sonnet' },
    });
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [child] });
    useSessionUIStore.setState({
      availableWorktreesByProject: new Map([
        ['/repo', [{ path: '/wt/feature', projectDirectory: '/repo', branch: 'feature/stale', label: 'feature/stale' }]],
      ]),
    });
    const directories = new Map(useGitStore.getState().directories);
    directories.set('/wt/feature', makeGitEntry('HEAD'));
    useGitStore.setState({ directories });

    await renderRow({ sessionId: child.id, directory: '/wt/feature', folderInBanner: false, archivedSpace: false });
    expect(host.querySelector('[data-readonly-session-meta]')?.textContent).not.toContain('feature/stale');
    expect(host.querySelector('[data-readonly-session-meta]')?.textContent).toContain('default');

    await act(async () => {
      directories.set('/wt/feature', makeGitEntry('feature/live'));
      useGitStore.setState({ directories: new Map(directories) });
    });
    await renderRow({ sessionId: child.id, directory: '/wt/feature', folderInBanner: true, archivedSpace: false });
    expect(host.querySelector('[data-readonly-session-meta]')?.textContent).not.toContain('feature/live');

    await renderRow({ sessionId: child.id, directory: '/wt/feature', folderInBanner: false, archivedSpace: true });
    expect(host.querySelector('[data-readonly-session-meta]')?.textContent).not.toContain('feature/live');
  });

  test('omits branch for chat directories and respects catalog variants vs unknown models', async () => {
    useDirectoryStore.setState({ homeDirectory: '/Users/alice' });
    const chatChild = makeSession({
      id: 'ses_chat_child',
      parentID: 'ses_lead',
      directory: '/Users/alice/.config/openchamber/chats/demo',
      agent: 'plan',
      model: { providerID: 'anthropic', id: 'claude-haiku', variant: 'high' },
    });
    const unknownModelChild = makeSession({
      id: 'ses_unknown_model',
      parentID: 'ses_lead',
      directory: '/wt/feature',
      agent: 'build',
      model: { providerID: 'custom', id: 'custom-reasoner', variant: 'xhigh' },
    });
    runtime.childStores.ensureChild(chatChild.directory, { bootstrap: false }).setState({ session: [chatChild] });
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [unknownModelChild] });
    const directories = new Map(useGitStore.getState().directories);
    directories.set(chatChild.directory, makeGitEntry('main'));
    useGitStore.setState({ directories });

    await renderRow({ sessionId: chatChild.id, directory: chatChild.directory, folderInBanner: false, archivedSpace: false });
    const chatText = host.querySelector('[data-readonly-session-meta]')?.textContent ?? '';
    expect(chatText).toContain('plan');
    expect(chatText).toContain('Claude Haiku');
    expect(chatText).not.toContain('high');
    expect(chatText).not.toContain('main');

    await renderRow({ sessionId: unknownModelChild.id, directory: '/wt/feature', folderInBanner: false, archivedSpace: false });
    const unknownText = host.querySelector('[data-readonly-session-meta]')?.textContent ?? '';
    expect(unknownText).toContain('build');
    expect(unknownText).toContain('Custom Reasoner');
    expect(unknownText).toContain('xhigh');
  });

  test('renders nothing for a non-child read-only session without bootstrapping an unadmitted folder', async () => {
    const rootSession = makeSession({
      id: 'ses_root',
      directory: '/tmp/outside-root',
      agent: 'build',
      model: { providerID: 'anthropic', id: 'claude-sonnet', variant: 'high' },
    });
    runtime.childStores.ensureChild('/repo', { bootstrap: false }).setState({ session: [rootSession] });

    await renderRow({ sessionId: rootSession.id, directory: '/repo', folderInBanner: true, archivedSpace: false });
    expect(host.querySelector('[data-readonly-session-meta]')).toBeNull();
    expect(runtime.childStores.getChild('/tmp/outside-root')).toBeUndefined();
  });

  test('never bootstraps an unadmitted child folder and reads fallback identity and parent from the admitted store', async () => {
    const lead = makeSession({ id: 'ses_lead', directory: '/repo', title: 'Admitted lead' });
    const detachedChild = makeSession({
      id: 'ses_detached_child',
      parentID: lead.id,
      directory: '/tmp/deleted-worktree',
    });
    const assistantMsg: AssistantMessage = {
      id: 'msg_detached',
      sessionID: detachedChild.id,
      role: 'assistant',
      time: { created: 20 },
      agent: 'build',
      providerID: 'anthropic',
      modelID: 'claude-sonnet',
      variant: 'medium',
    };
    runtime.childStores.ensureChild('/repo', { bootstrap: false }).setState({
      session: [lead, detachedChild],
      message: { [detachedChild.id]: [assistantMsg] },
    });

    const opened: Array<{ id: string; directory: string | null }> = [];
    await renderRow({ sessionId: detachedChild.id, directory: '/repo', folderInBanner: true, archivedSpace: false }, opened);

    expect(runtime.childStores.getChild('/tmp/deleted-worktree')).toBeUndefined();
    const row = host.querySelector('[data-readonly-session-meta]');
    expect(row?.textContent).toContain('build');
    expect(row?.textContent).toContain('Claude Sonnet');
    expect(row?.textContent).toContain('medium');
    expect(row?.textContent).toContain('Admitted lead');
    const parentButton = row?.querySelector<HTMLButtonElement>('button');
    expect(parentButton).not.toBeNull();
    await act(async () => parentButton?.click());
    expect(opened).toEqual([{ id: lead.id, directory: '/repo' }]);
  });

  test('hides parent button when hideReturnToParent is true while keeping identity and branch', async () => {
    const lead = makeSession({ id: 'ses_lead', directory: '/repo', title: 'Pinned lead' });
    const child = makeSession({
      id: 'ses_child',
      parentID: lead.id,
      directory: '/wt/feature',
      agent: 'build',
      model: { providerID: 'anthropic', id: 'claude-sonnet', variant: 'high' },
    });
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [lead, child] });
    useSessionUIStore.setState({
      worktreeMetadata: new Map([[child.id, { path: '/wt/feature', projectDirectory: '/repo', branch: '  feature/pinned  ', label: 'feature/pinned' }]]),
    });

    await renderRow({
      sessionId: child.id,
      directory: '/wt/feature',
      folderInBanner: false,
      archivedSpace: false,
      hideReturnToParent: true,
    });

    const row = host.querySelector('[data-readonly-session-meta]');
    expect(row?.textContent).toContain('build');
    expect(row?.textContent).toContain('Claude Sonnet');
    expect(row?.textContent).toContain('feature/pinned');
    expect(row?.querySelector('button')).toBeNull();
  });

  test('triggers git ensureStatus for admitted child branch directories only when branch display is active', async () => {
    const child = makeSession({
      id: 'ses_git_child',
      parentID: 'ses_lead',
      directory: '/repo',
      agent: 'build',
      model: { providerID: 'anthropic', id: 'claude-sonnet' },
    });
    runtime.childStores.ensureChild('/repo', { bootstrap: false }).setState({ session: [child] });
    const ensured: string[] = [];
    let notifyEnsured: (() => void) | null = null;
    const ensuredOnce = new Promise<void>((resolve) => {
      notifyEnsured = resolve;
    });
    const originalEnsure = useGitStore.getState().ensureStatus;
    useGitStore.setState({
      ensureStatus: async (dir) => {
        ensured.push(dir);
        notifyEnsured?.();
      },
    });
    // SAFETY: test checks only that ensureStatus receives the runtime git object when branch display is enabled.
    const runtimeApis = { git: {} } as RuntimeAPIs;

    try {
      await renderRow({ sessionId: child.id, directory: '/repo', folderInBanner: true, archivedSpace: false }, [], runtimeApis);
      await renderRow({ sessionId: child.id, directory: '/repo', folderInBanner: false, archivedSpace: true }, [], runtimeApis);
      await Promise.resolve();
      expect(ensured).toEqual([]);

      await renderRow({ sessionId: child.id, directory: '/repo', folderInBanner: false, archivedSpace: false }, [], runtimeApis);
      await ensuredOnce;
      expect(ensured).toEqual(['/repo']);
    } finally {
      await act(async () => root.render(null));
      useGitStore.setState({ ensureStatus: originalEnsure });
    }
  });
});
