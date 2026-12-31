import React, { act } from 'react';
import { afterEach, beforeEach, expect, jest, setDefaultTimeout, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Root } from 'react-dom/client';
import type { Agent, Model } from '@/lib/opencode/model';
import type { ScheduledTask } from '@/lib/scheduledTasksApi';
import type { DirectoryScopedConfig, ProviderWithModelList } from '@/stores/config/types';

// The first mount loads the whole editor, which takes seconds on a busy machine.
setDefaultTimeout(30_000);

type Defaults = { providerId: string; modelId: string; variant: string | null; agentName: string };

const ALPHA = '/work/alpha';
const BETA = '/work/beta';
const CHATS = '/home/me/chats';

const model = (providerID: string, id: string, modelID: string, variants: string[]): Model => ({
  id, modelID, providerID, name: id,
  capabilities: { tools: true, input: ['text'], output: ['text'] },
  variants: variants.map((variant) => ({ id: variant })),
  time: { released: 0 }, cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }], status: 'active', enabled: true,
  limit: { context: 0, output: 0 },
});
const provider = (id: string, models: Model[]): ProviderWithModelList => ({ id, name: id, activation: 'enabled', package: id, models });
const agent = (name: string, displayName: string): Agent => ({
  id: name, name, displayName, mode: 'primary', request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [],
});
const catalog = (providers: ProviderWithModelList[], agents: Agent[], providersLoaded = true): DirectoryScopedConfig => ({
  providers, agents,
  currentProviderId: '', currentModelId: '', currentAgentName: undefined, selectedProviderId: '',
  agentModelSelections: {}, defaultProviders: {}, providersLoaded, agentsLoaded: true,
});
const betaCatalog = (providersLoaded: boolean) => catalog(
  [provider('betalab', [model('betalab', 'stream-300cps', 'stream-300cps-upstream', ['high', 'low']), model('betalab', 'plain', 'plain', [])])],
  [agent('beta-agent', 'Beta agent')],
  providersLoaded,
);
const task = (execution: Partial<ScheduledTask['execution']>): ScheduledTask => ({
  id: 'task-1', name: 'Sweep', enabled: true,
  schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
  execution: { prompt: 'sweep', providerID: '', modelID: '', ...execution },
  state: { createdAt: 1, updatedAt: 1 },
});

let dom: Window;
let root: Root;
let createRoot: typeof import('react-dom/client').createRoot;
let editor: typeof import('./ScheduledTaskEditorDialog');
let tasksView: typeof import('./ScheduledTasksDialog');
let i18n: typeof import('@/lib/i18n');
let sync: typeof import('@/sync/sync-context');
let runtime: typeof import('@/contexts/RuntimeAPIProvider');
let theme: typeof import('@/contexts/ThemeSystemContext');
let chats: typeof import('@/lib/chatDirectories');
let client: typeof import('@/lib/opencode/client');
let apis: ReturnType<typeof import('../../../browser/src/api').createWebAPIs>;
let config: typeof import('@/stores/useConfigStore');
let projects: typeof import('@/stores/useProjectsStore');
let configBefore: ReturnType<typeof import('@/stores/useConfigStore').useConfigStore.getState>;
let projectsBefore: ReturnType<typeof import('@/stores/useProjectsStore').useProjectsStore.getState>;
let offline: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;
let betaKey = '';
let directoryKey: (directory: string) => string;
const globals = new Map<string, PropertyDescriptor | undefined>();
const asked: string[] = [];
const answers = new Map<string, Defaults>();
const held = new Map<string, (defaults: Defaults | null) => void>();
const saved: Array<{ execution: Partial<ScheduledTask['execution']>; projectId: string }> = [];

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement, HTMLTextAreaElement: dom.HTMLTextAreaElement, HTMLButtonElement: dom.HTMLButtonElement,
    Event: dom.Event, CustomEvent: dom.CustomEvent, MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent, KeyboardEvent: dom.KeyboardEvent, FocusEvent: dom.FocusEvent,
    DOMRect: dom.DOMRect, getComputedStyle: dom.getComputedStyle.bind(dom), ResizeObserver: dom.ResizeObserver, MutationObserver: dom.MutationObserver,
    matchMedia: dom.matchMedia.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    setTimeout: dom.setTimeout.bind(dom), clearTimeout: dom.clearTimeout.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(values)) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  offline = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 503 }));
  ({ createRoot } = await import('react-dom/client'));
  editor = await import('./ScheduledTaskEditorDialog');
  tasksView = await import('./ScheduledTasksDialog');
  i18n = await import('@/lib/i18n');
  sync = await import('@/sync/sync-context');
  runtime = await import('@/contexts/RuntimeAPIProvider');
  theme = await import('@/contexts/ThemeSystemContext');
  chats = await import('@/lib/chatDirectories');
  client = await import('@/lib/opencode/client');
  apis = (await import('../../../browser/src/api')).createWebAPIs();
  config = await import('@/stores/useConfigStore');
  projects = await import('@/stores/useProjectsStore');
  const { toConfigDirectoryKey } = await import('@/stores/config/directories');
  directoryKey = toConfigDirectoryKey;
  betaKey = toConfigDirectoryKey(BETA);
  asked.length = 0;
  answers.clear();
  held.clear();
  saved.length = 0;
  configBefore = config.useConfigStore.getState();
  projectsBefore = projects.useProjectsStore.getState();
  config.useConfigStore.setState({
    activeDirectoryKey: toConfigDirectoryKey(ALPHA),
    providers: [provider('alphalab', [model('alphalab', 'alpha-model', 'alpha-model', [])])],
    agents: [agent('alpha-agent', 'Alpha agent')],
    providersLoaded: true,
    agentsLoaded: true,
    directoryScoped: { [betaKey]: betaCatalog(true) },
    loadProviders: async () => undefined,
    loadAgents: async () => true,
    resolveDirectoryDefaultSelection: (directory) => {
      asked.push(directory);
      const answer = answers.get(directory);
      return answer ? Promise.resolve(answer) : new Promise((done) => { held.set(directory, done); });
    },
  });
  projects.useProjectsStore.setState({ projects: [{ id: 'alpha', path: ALPHA }, { id: 'beta', path: BETA }] });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

// Work React queued outside act outlives the unmount and reads `window` when it runs. This effect is
// queued behind all of it, so once it runs the globals can go.
const AfterQueuedWork = ({ done }: { done: () => void }) => {
  React.useEffect(done, [done]);
  return null;
};
const finishQueuedReactWork = () => new Promise<void>((done) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  createRoot(document.createElement('div')).render(<AfterQueuedWork done={done} />);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await finishQueuedReactWork();
  offline.mockRestore();
  config.useConfigStore.setState(configBefore, true);
  projects.useProjectsStore.setState(projectsBefore, true);
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
  await dom.happyDOM.abort();
  dom.close();
});

const sdk = OpenCode.make({ baseUrl: 'http://editor.test', fetch: () => new Promise<Response>(() => undefined) });

const mount = (node: React.ReactNode) => act(async () => root.render(
  <runtime.RuntimeAPIProvider apis={apis}>
  <theme.ThemeSystemProvider>
  <i18n.I18nProvider>
    <sync.SyncProvider sdk={sdk} directory={ALPHA}>{node}</sync.SyncProvider>
  </i18n.I18nProvider>
  </theme.ThemeSystemProvider>
  </runtime.RuntimeAPIProvider>,
));
const show = (props: { projectId: string; task?: ScheduledTask | null; open?: boolean }) => mount(
  <editor.ScheduledTaskEditorDialog
    open={props.open ?? true}
    task={props.task ?? null}
    projectId={props.projectId}
    scopes={[{ id: 'alpha', label: 'Alpha' }, { id: 'beta', label: 'Beta' }, { id: chats.CHAT_DRAFT_PROJECT_ID, label: 'Chats' }]}
    onOpenChange={() => undefined}
    onSave={async (draft, projectId) => { saved.push({ execution: draft.execution ?? {}, projectId }); }}
  />,
);
const removeBetaInAnotherWindow = () => act(async () => {
  projects.useProjectsStore.getState().synchronizeFromSettings({ projects: [{ id: 'alpha', path: ALPHA }], activeProjectId: 'alpha' });
});

const buttons = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const byText = (selector: string, label: string) => buttons(selector).find((node) => node.textContent?.trim() === label);
const press = (node: HTMLElement | undefined) => act(async () => {
  node?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 }));
  node?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  node?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse', button: 0 }));
  node?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
  node?.click();
});
const save = () => press(byText('button', 'Save'));
const type = (selector: string, value: string) => act(async () => {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!field) throw new Error(`no field ${selector}`);
  const prototype = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

test('a new task in another project lists that project\'s agents, not the active one\'s', async () => {
  answers.set(BETA, { providerId: 'betalab', modelId: 'stream-300cps', variant: 'low', agentName: 'beta-agent' });
  await show({ projectId: 'beta' });
  await press(byText('[data-slot="dropdown-menu-trigger"]', 'Beta agent'));
  const listed = buttons('[role="menuitem"], [role="menuitemradio"]').map((node) => node.textContent?.trim());
  expect(listed.some((label) => label?.includes('Beta agent'))).toBe(true);
  expect(listed.some((label) => label?.includes('Alpha agent'))).toBe(false);
});

const BETA_DEFAULTS: Defaults = { providerId: 'betalab', modelId: 'stream-300cps', variant: 'low', agentName: 'beta-agent' };
const savedChoices = () => saved.map(({ projectId, execution }) => [projectId, execution.providerID, execution.modelID, execution.variant, execution.agent]);

const saveDisabled = () => byText('button', 'Save')?.hasAttribute('disabled');
const moveNewTaskFromAlphaToBeta = async () => {
  answers.set(ALPHA, { providerId: 'alphalab', modelId: 'alpha-model', variant: null, agentName: 'alpha-agent' });
  await show({ projectId: 'alpha' });
  await type('#sched-name', 'Sweep');
  await type('#sched-prompt', 'sweep');
  await press(byText('[data-slot="select-trigger"]', 'Alpha'));
  await press(byText('[role="option"]', 'Beta'));
  expect(asked).toEqual([ALPHA, BETA]);
  expect(saveDisabled()).toBe(true);
};

test('a new task moved to another project waits for that project\'s defaults and saves only those', async () => {
  await moveNewTaskFromAlphaToBeta();
  await act(async () => held.get(BETA)?.(BETA_DEFAULTS));
  await save();
  expect(savedChoices()).toEqual([['beta', 'betalab', 'stream-300cps', 'low', 'beta-agent']]);
});

test('a new task moved to a project without defaults keeps nothing the first project filled in', async () => {
  await moveNewTaskFromAlphaToBeta();
  await act(async () => held.get(BETA)?.(null));
  expect(saveDisabled()).toBe(false);
  await save();
  expect(saved).toEqual([]);
});

test('a model and agent picked by hand release Save while the project\'s defaults stall', async () => {
  await show({ projectId: 'beta' });
  await type('#sched-name', 'Sweep');
  await type('#sched-prompt', 'sweep');
  expect(saveDisabled()).toBe(true);
  await press(byText('[data-slot="dropdown-menu-trigger"]', 'Not selected'));
  // happy-dom lays the list out at zero height, so no rows render: search and pick with the keyboard.
  await type('input[role="combobox"]', 'plain');
  await act(async () => {
    document.querySelector('input[role="combobox"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await press(buttons('[data-slot="dropdown-menu-trigger"]').at(-1));
  await press(buttons('[role="menuitem"], [role="menuitemradio"]').find((node) => node.textContent?.includes('Beta agent')));
  expect(saveDisabled()).toBe(false);
  await save();
  expect(savedChoices()).toEqual([['beta', 'betalab', 'plain', undefined, 'beta-agent']]);
});

test('a catalog not yet confirmed for the task\'s project leaves its saved thinking level alone', async () => {
  config.useConfigStore.setState(({ directoryScoped }) => ({ directoryScoped: { ...directoryScoped, [betaKey]: betaCatalog(false) } }));
  await show({ projectId: 'beta', task: task({ providerID: 'betalab', modelID: 'plain', variant: 'high', agent: 'beta-agent' }) });
  await save();
  expect(savedChoices()).toEqual([['beta', 'betalab', 'plain', 'high', 'beta-agent']]);
});

test('a task saved with the upstream model id still offers that model\'s thinking levels', async () => {
  await show({ projectId: 'beta', task: task({ providerID: 'betalab', modelID: 'stream-300cps-upstream', variant: 'high', agent: 'beta-agent' }) });
  const level = byText('[data-slot="select-trigger"]', 'high');
  expect(level?.hasAttribute('data-disabled')).toBe(false);
});

test('opening the editor for another project asks only that project for defaults', async () => {
  await show({ projectId: 'alpha', open: false });
  await show({ projectId: 'beta' });
  expect(asked).toEqual([BETA]);
});

test('opening a task reads only that task, never the one the editor showed before', async () => {
  const shownBefore = { ...task({ providerID: 'betalab', modelID: 'plain', variant: 'high', agent: 'alpha-agent' }), id: 'task-a' };
  await show({ projectId: 'alpha', open: false });
  await show({ projectId: 'alpha', task: shownBefore });
  await show({ projectId: 'alpha', task: shownBefore, open: false });
  await show({ projectId: 'beta', task: task({ providerID: 'betalab', modelID: 'stream-300cps', variant: 'high', agent: 'beta-agent' }) });
  await save();
  expect(asked).toEqual([]);
  expect(savedChoices()).toEqual([['beta', 'betalab', 'stream-300cps', 'high', 'beta-agent']]);
});

test('a saved agent its own project does not list stays as saved when the editor opens from another project', async () => {
  answers.set(BETA, BETA_DEFAULTS);
  await show({ projectId: 'alpha', open: false });
  await show({ projectId: 'beta', task: task({ providerID: 'betalab', modelID: 'plain', agent: 'removed-agent' }) });
  await save();
  expect(asked).toEqual([]);
  expect(savedChoices()).toEqual([['beta', 'betalab', 'plain', undefined, 'removed-agent']]);
});

test('a task on the session defaults keeps its stored execution through an edit and asks the project for nothing', async () => {
  answers.set(BETA, BETA_DEFAULTS);
  await show({ projectId: 'beta', open: false });
  await show({ projectId: 'beta', task: task({ useDefaults: true, providerID: 'betalab', modelID: 'plain', variant: 'high', agent: 'plan' }) });
  await type('#sched-name', 'Sweep again');
  await save();
  expect(asked).toEqual([]);
  expect(savedChoices()).toEqual([['beta', 'betalab', 'plain', 'high', 'plan']]);
});

test('a new task whose project another window removes stays on that project and holds Save', async () => {
  answers.set(ALPHA, { providerId: 'alphalab', modelId: 'alpha-model', variant: null, agentName: 'alpha-agent' });
  answers.set(BETA, BETA_DEFAULTS);
  await mount(<tasksView.ScheduledTasksView layout="page" onLeave={() => undefined} />);
  await press(byText('button', 'beta'));
  await press(byText('button', 'New task'));
  await type('#sched-name', 'Sweep');
  await type('#sched-prompt', 'sweep');
  expect(saveDisabled()).toBe(false);
  await removeBetaInAnotherWindow();
  expect(document.body.textContent).toContain('This project was removed');
  expect(saveDisabled()).toBe(true);
});

test('a project picked on the page stays selected when another project is renamed', async () => {
  projects.useProjectsStore.setState({ activeProjectId: 'alpha' });
  await mount(<tasksView.ScheduledTasksView layout="page" onLeave={() => undefined} />);
  await press(byText('button', 'beta'));
  expect(byText('button[aria-current="true"]', 'beta')).toBeDefined();
  await act(async () => projects.useProjectsStore.setState((state) => ({
    projects: state.projects.map((project) => (project.id === 'alpha' ? { ...project, label: 'Renamed' } : project)),
  })));
  expect(byText('button', 'Renamed')).toBeDefined();
  expect(byText('button[aria-current="true"]', 'beta')).toBeDefined();
});

test('a new task whose only project another window removes can still move to Chats', async () => {
  projects.useProjectsStore.setState({ projects: [{ id: 'beta', path: BETA }] });
  answers.set(BETA, BETA_DEFAULTS);
  await mount(<tasksView.ScheduledTasksView layout="page" onLeave={() => undefined} />);
  await press(byText('button', 'New task'));
  await act(async () => {
    projects.useProjectsStore.getState().synchronizeFromSettings({ projects: [], activeProjectId: '' });
  });
  expect(document.body.textContent).toContain('This project was removed');
  const editorProject = document.querySelector<HTMLElement>('[role="dialog"] [data-slot="select-trigger"]');
  await press(editorProject ?? undefined);
  await press(byText('[role="option"]', 'Chats'));
  expect(document.body.textContent).not.toContain('This project was removed');
});

test('a relative time carries a rounded-up remainder into the larger unit', async () => {
  const minute = 60_000;
  const nextIn = (id: string, delay: number): ScheduledTask => ({
    ...task({ useDefaults: true }), id, name: id, state: { createdAt: 1, updatedAt: 1, nextRunAt: Date.now() + delay },
  });
  offline.mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.endsWith('/scheduled-tasks')) return new Response(null, { status: 503 });
    return Response.json({ tasks: [
      nextIn('minutes', 60 * minute - 10_000),
      nextIn('hours', 120 * minute - 10_000),
      nextIn('days', 48 * 60 * minute - 15 * minute),
    ] });
  });
  await mount(<tasksView.ScheduledTasksView layout="page" onLeave={() => undefined} />);
  await act(async () => { await new Promise((done) => setImmediate(done)); });
  const text = document.body.textContent ?? '';
  expect(text).toContain('in 1h');
  expect(text).toContain('in 2h');
  expect(text).toContain('in 2d');
  expect(text).not.toContain('60m');
  expect(text).not.toContain('24h');
});

const fails = () => Promise.reject(new Error('offline'));
const shown = (label: string) => (document.body.textContent ?? '').split(label).length - 1;
const useRealLoaders = () => config.useConfigStore.setState({
  directoryScoped: {},
  settingsDefaultsLoaded: true,
  loadProviders: configBefore.loadProviders,
  loadAgents: configBefore.loadAgents,
  loadSessionDefaults: async () => true,
  resolveDirectoryDefaultSelection: configBefore.resolveDirectoryDefaultSelection,
});
const advance = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 250) await act(async () => { jest.advanceTimersByTime(250); });
};
const withCatalogClient = async (body: (catalogs: {
  providers: ReturnType<typeof spyOn<typeof client.opencodeClient, 'getProvidersForConfig'>>;
  agents: ReturnType<typeof spyOn<typeof client.opencodeClient, 'listAgents'>>;
}) => Promise<void>) => {
  const providers = spyOn(client.opencodeClient, 'getProvidersForConfig');
  const agents = spyOn(client.opencodeClient, 'listAgents');
  const getConfig = spyOn(client.opencodeClient, 'getConfig').mockImplementation(fails);
  const fakeTimeout = globalThis.setTimeout;
  const fakeClear = globalThis.clearTimeout;
  jest.useFakeTimers();
  try {
    await body({ providers, agents });
  } finally {
    jest.useRealTimers();
    globalThis.setTimeout = fakeTimeout;
    globalThis.clearTimeout = fakeClear;
    providers.mockRestore();
    agents.mockRestore();
    getConfig.mockRestore();
  }
};
const betaAnswer = { providers: [provider('betalab', [])], models: [model('betalab', 'plain', 'plain', [])] };

test('another project\'s pickers load through every attempt, then each says unavailable for its own list', async () => {
  useRealLoaders();
  await withCatalogClient(async ({ providers, agents }) => {
    providers.mockImplementation(fails);
    agents.mockImplementation(fails);
    await show({ projectId: 'beta' });
    expect([shown('Loading...'), shown('Unavailable')]).toEqual([2, 0]);
    await advance(500);
    expect([shown('Loading...'), shown('Unavailable')]).toEqual([2, 0]);
    await advance(1_500);
    expect([shown('Loading...'), shown('Unavailable')]).toEqual([0, 2]);

    providers.mockResolvedValue(betaAnswer);
    await act(async () => { await config.useConfigStore.getState().loadProviders({ directory: BETA }); });
    expect([shown('Loading...'), shown('Unavailable')]).toEqual([0, 1]);
  });
});

test('the active project\'s pickers keep loading while the app retries on its own, and say unavailable after the last failure', async () => {
  useRealLoaders();
  config.useConfigStore.setState({ providers: [], agents: [], providersLoaded: false, agentsLoaded: false });
  await withCatalogClient(async ({ providers, agents }) => {
    providers.mockImplementation(fails);
    agents.mockImplementation(fails);
    await show({ projectId: 'alpha' });
    await advance(2_000);
    expect(providers.mock.calls.length).toBe(3);
    expect([shown('Loading...'), shown('Unavailable')]).toEqual([2, 0]);
    await advance(3_500);
    expect(providers.mock.calls.length).toBe(6);
    expect([shown('Loading...'), shown('Unavailable')]).toEqual([2, 0]);
    await advance(5_000);
    expect(providers.mock.calls.length).toBe(6);
    expect([shown('Loading...'), shown('Unavailable')]).toEqual([0, 2]);
  });
});

test('Auto as the configured default pins a named model instead, the composer\'s own', async () => {
  useRealLoaders();
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useRoutingStore } = await import('@/stores/useRoutingStore');
  const uiBefore = useUIStore.getState();
  const routingBefore = useRoutingStore.getState();
  useUIStore.setState({ lastSelectedModel: 'betalab/plain', routingFeatureAvailable: true });
  useRoutingStore.setState({ loaded: true, available: true, autoReady: true });
  config.useConfigStore.setState({ settingsDefaultModel: 'openchamber/auto' });
  try {
    await withCatalogClient(async ({ providers, agents }) => {
      providers.mockResolvedValue({ providers: [provider('betalab', [])], models: [model('betalab', 'first', 'first', []), model('betalab', 'plain', 'plain', [])] });
      agents.mockResolvedValue([agent('beta-agent', 'Beta agent')]);
      await show({ projectId: 'beta' });
      await type('#sched-name', 'Sweep');
      await type('#sched-prompt', 'sweep');
      await save();
      expect(savedChoices()).toEqual([['beta', 'betalab', 'plain', undefined, 'beta-agent']]);
    });
  } finally {
    useUIStore.setState(uiBefore, true);
    useRoutingStore.setState(routingBefore, true);
  }
});

test('a configured agent the project\'s failed agent read could not confirm is never pinned', async () => {
  useRealLoaders();
  config.useConfigStore.setState({ settingsDefaultModel: 'betalab/plain', settingsDefaultAgent: 'ghost' });
  await withCatalogClient(async ({ providers, agents }) => {
    providers.mockResolvedValue(betaAnswer);
    agents.mockImplementation(fails);
    await show({ projectId: 'beta' });
    await type('#sched-name', 'Sweep');
    await type('#sched-prompt', 'sweep');
    await advance(2_000);
    await save();
    expect(savedChoices()).toEqual([['beta', 'betalab', 'plain', undefined, undefined]]);
  });
});

const pickModel = async (label: string, query: string) => {
  await press(byText('[data-slot="dropdown-menu-trigger"]', label));
  await type('input[role="combobox"]', query);
  await act(async () => {
    document.querySelector('input[role="combobox"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
};

test('a hand-picked model the next project also offers stays, and only the agent it lacks is replaced', async () => {
  const shared = provider('sharedlab', [model('sharedlab', 'shared-model', 'shared-model', [])]);
  config.useConfigStore.setState(({ providers, directoryScoped }) => ({
    providers: [...providers, shared],
    directoryScoped: { [betaKey]: { ...directoryScoped[betaKey], providers: [...directoryScoped[betaKey].providers, shared] } },
  }));
  answers.set(ALPHA, { providerId: 'alphalab', modelId: 'alpha-model', variant: null, agentName: 'alpha-agent' });
  await show({ projectId: 'alpha' });
  await type('#sched-name', 'Sweep');
  await type('#sched-prompt', 'sweep');
  await pickModel('alpha-model', 'shared-model');
  await press(byText('[data-slot="select-trigger"]', 'Alpha'));
  await press(byText('[role="option"]', 'Beta'));
  expect(saveDisabled()).toBe(true);
  await act(async () => held.get(BETA)?.(BETA_DEFAULTS));
  await save();
  expect(savedChoices()).toEqual([['beta', 'sharedlab', 'shared-model', undefined, 'beta-agent']]);
});

test('a moved task keeps its choices while the new project\'s catalogs are unread, and replaces what they lack once they load', async () => {
  const unread = { ...catalog([provider('alphalab', [model('alphalab', 'alpha-model', 'alpha-model', ['low'])])], [], false), agentsLoaded: false };
  config.useConfigStore.setState({
    providers: [provider('alphalab', [model('alphalab', 'alpha-model', 'alpha-model', ['max'])])],
    directoryScoped: { [betaKey]: unread },
  });
  answers.set(BETA, BETA_DEFAULTS);
  await show({ projectId: 'alpha', task: task({ providerID: 'alphalab', modelID: 'alpha-model', variant: 'max', agent: 'alpha-agent' }) });
  await press(byText('[data-slot="select-trigger"]', 'Alpha'));
  await press(byText('[role="option"]', 'Beta'));
  await save();
  await act(async () => config.useConfigStore.setState({ directoryScoped: { [betaKey]: betaCatalog(true) } }));
  await save();
  expect(asked).toEqual([BETA, BETA]);
  expect(savedChoices()).toEqual([
    ['beta', 'alphalab', 'alpha-model', 'max', 'alpha-agent'],
    ['beta', 'betalab', 'stream-300cps', 'low', 'beta-agent'],
  ]);
});

const WORKTREE = '/work/beta-worktrees/quiet-otter';
const withWorktreeSession = async (body: (confirmTargets: () => Promise<void>) => Promise<void>) => {
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const before = useGlobalSessionsStore.getState();
  let release = (): void => undefined;
  const gate = new Promise<void>((done) => { release = () => done(); });
  offline.mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes('/targets/eligible')) return new Response(null, { status: 503 });
    await gate;
    return Response.json({ eligible: [{ sessionId: 'ses_worktree' }] });
  });
  useGlobalSessionsStore.setState({
    activeSessions: [{ id: 'ses_worktree', title: 'Worktree session', directory: WORKTREE, projectID: 'beta', cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 } }],
    hasLoaded: true, status: 'ready',
  });
  config.useConfigStore.setState(({ directoryScoped }) => ({ directoryScoped: {
    ...directoryScoped,
    [directoryKey(WORKTREE)]: catalog([provider('treelab', [model('treelab', 'tree-model', 'tree-model', []), model('treelab', 'tree-other', 'tree-other', [])])], [agent('tree-agent', 'Tree agent')]),
  } }));
  try {
    await body(() => act(async () => { release(); await new Promise((done) => setImmediate(done)); }));
  } finally {
    useGlobalSessionsStore.setState(before, true);
  }
};

test('a task for an existing session lists and saves what that session\'s worktree offers, not the project root', async () => {
  answers.set(BETA, BETA_DEFAULTS);
  answers.set(WORKTREE, { providerId: 'treelab', modelId: 'tree-model', variant: null, agentName: 'tree-agent' });
  await withWorktreeSession(async (confirmTargets) => {
    await show({ projectId: 'beta' });
    await type('#sched-name', 'Sweep');
    await type('#sched-prompt', 'sweep');
    await press(byText('[data-slot="select-trigger"]', 'New session'));
    await press(byText('[role="option"]', 'Existing session'));
    expect(document.body.textContent).not.toContain('Beta agent');
    await confirmTargets();
    await press(byText('button', 'Target session'));
    await press(byText('[cmdk-item]', 'Worktree session'));
    expect(asked).toEqual([BETA, WORKTREE]);
    await pickModel('tree-model', 'tree-other');
    await press(byText('[data-slot="dropdown-menu-trigger"]', 'Tree agent'));
    const listed = buttons('[role="menuitem"], [role="menuitemradio"]');
    expect(listed.some((node) => node.textContent?.includes('Beta agent'))).toBe(false);
    await press(listed.find((node) => node.textContent?.includes('Tree agent')));
    await save();
    expect(savedChoices()).toEqual([['beta', 'treelab', 'tree-other', undefined, 'tree-agent']]);
  });
});

test('an existing-session task without a model asks no directory until its session is found, and holds Save meanwhile', async () => {
  answers.set(BETA, BETA_DEFAULTS);
  answers.set(WORKTREE, { providerId: 'treelab', modelId: 'tree-model', variant: null, agentName: 'tree-agent' });
  await withWorktreeSession(async (confirmTargets) => {
    await show({ projectId: 'beta', task: { ...task({}), targetSessionId: 'ses_worktree' } });
    expect(asked).toEqual([]);
    expect(saveDisabled()).toBe(true);
    await confirmTargets();
    await save();
    expect(asked).toEqual([WORKTREE]);
    expect(savedChoices()).toEqual([['beta', 'treelab', 'tree-model', undefined, undefined]]);
  });
});

test('a task on the session defaults whose project goes away says so and holds Save', async () => {
  await show({ projectId: 'beta', task: task({ useDefaults: true }) });
  expect(saveDisabled()).toBe(false);
  await removeBetaInAnotherWindow();
  expect(document.body.textContent).toContain('This project was removed');
  expect(saveDisabled()).toBe(true);
});

const STORED_CHATS = '/home/me/old-chats';
const CHATS_DEFAULTS: Defaults = { providerId: 'chatlab', modelId: 'chat-model', variant: null, agentName: 'chat-agent' };
const chatsCatalog = (variants: string[]) => catalog([provider('chatlab', [model('chatlab', 'chat-model', 'chat-model', variants)])], [agent('chat-agent', 'Chat agent')]);
const sessionDefaultsBox = () => document.querySelector<HTMLElement>('[role="checkbox"][aria-label="Use session defaults"]');
const toggleDefaults = async (on: boolean) => {
  await act(async () => byText('label > span', 'Use session defaults')?.click());
  expect(sessionDefaultsBox()?.getAttribute('aria-checked')).toBe(String(on));
};
const withStoredChatsRoot = async (runtimeKey: string, body: (lookup: { fail: (failing: boolean) => void; confirm: () => Promise<void> }) => Promise<void>) => {
  const legacy = '/home/me/.config/openchamber/chats';
  const { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { getSafeStorage } = await import('@/stores/utils/safeStorage');
  const before = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  let failing = false;
  let release = (): void => undefined;
  const released = new Promise<void>((done) => { release = () => done(); });
  const home = spyOn(client.opencodeClient, 'getFilesystemHomeInfo').mockImplementation(async () => {
    if (failing) throw new Error('offline');
    await released;
    return { home: '/home/me', chatsRoot: CHATS };
  });
  try {
    getSafeStorage().setItem(`oc.chats-roots.v1.${runtimeKey}`, JSON.stringify({ configured: STORED_CHATS, legacy, canonicalConfigured: STORED_CHATS, canonicalLegacy: legacy }));
    switchRuntimeEndpoint({ apiBaseUrl: 'http://editor.test', runtimeKey });
    config.useConfigStore.setState({ directoryScoped: { [directoryKey(CHATS)]: chatsCatalog([]), [directoryKey(STORED_CHATS)]: chatsCatalog([]) } });
    answers.set(STORED_CHATS, { providerId: 'oldlab', modelId: 'old-model', variant: 'old-variant', agentName: 'old-agent' });
    await body({
      fail: (value) => { failing = value; },
      confirm: () => act(async () => {
        release();
        await chats.ensureChatsRootDirectory();
      }),
    });
  } finally {
    switchRuntimeEndpoint(before);
    home.mockRestore();
  }
};

test('a Chats task on the root an earlier launch stored reads nothing from it, and holds Save until the server names the root, on the session defaults too', async () => {
  await withStoredChatsRoot('editor-stored-chats', async ({ fail, confirm }) => {
    fail(true);
    await show({ projectId: chats.CHAT_DRAFT_PROJECT_ID });
    await type('#sched-name', 'Sweep');
    await type('#sched-prompt', 'sweep');
    expect(document.body.textContent).toContain('Couldn\'t load the models and agents for Chats.');
    expect(saveDisabled()).toBe(true);
    await toggleDefaults(true);
    expect(document.body.textContent).toContain('Couldn\'t load the models and agents for Chats.');
    expect(saveDisabled()).toBe(true);
    await toggleDefaults(false);

    fail(false);
    await press(byText('button', 'Try again'));
    expect(buttons('[data-slot="dropdown-menu-trigger"]').length).toBe(0);
    expect(saveDisabled()).toBe(true);
    await confirm();
    await act(async () => held.get(CHATS)?.(null));
    expect(saveDisabled()).toBe(false);
    await press(byText('[data-slot="dropdown-menu-trigger"]', 'Not selected'));
    await type('input[role="combobox"]', 'chat-model');
    await act(async () => {
      document.querySelector('input[role="combobox"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await save();
    expect(asked).toEqual([CHATS]);
    expect(savedChoices()).toEqual([[chats.CHAT_DRAFT_PROJECT_ID, 'chatlab', 'chat-model', undefined, undefined]]);
  });
});

test('a Chats task put on the session defaults before the server names its root saves nothing from the stored root, and nothing of it comes back when an edit takes them off', async () => {
  answers.set(CHATS, CHATS_DEFAULTS);
  await withStoredChatsRoot('editor-stored-chats-defaults', async ({ confirm }) => {
    await show({ projectId: chats.CHAT_DRAFT_PROJECT_ID });
    await type('#sched-name', 'Sweep');
    await type('#sched-prompt', 'sweep');
    await toggleDefaults(true);
    await save();
    expect(saved).toEqual([]);
    await confirm();
    await save();
    await show({ projectId: chats.CHAT_DRAFT_PROJECT_ID, open: false });
    await show({ projectId: chats.CHAT_DRAFT_PROJECT_ID, task: task(saved[0]?.execution ?? {}) });
    await toggleDefaults(false);
    await save();
    expect(asked).toEqual([CHATS]);
    expect(JSON.stringify(saved)).not.toContain('old');
    expect(savedChoices()).toEqual([
      [chats.CHAT_DRAFT_PROJECT_ID, '', '', undefined, undefined],
      [chats.CHAT_DRAFT_PROJECT_ID, 'chatlab', 'chat-model', undefined, undefined],
    ]);
  });
});

for (const steps of [['on', 'off', 'confirm'], ['on', 'confirm', 'off'], ['confirm', 'on'], ['on', 'confirm', 'off', 'on']]) {
  test(`a new Chats task on a stored root, session defaults toggled ${steps.join(', ')}, waits for the server's root and saves only its defaults`, async () => {
    answers.set(CHATS, CHATS_DEFAULTS);
    await withStoredChatsRoot(`editor-stored-chats-${steps.join('-')}`, async ({ confirm }) => {
      await show({ projectId: chats.CHAT_DRAFT_PROJECT_ID });
      await type('#sched-name', 'Sweep');
      await type('#sched-prompt', 'sweep');
      let named = false;
      for (const step of steps) {
        if (step === 'confirm') await confirm();
        else await toggleDefaults(step === 'on');
        named ||= step === 'confirm';
        expect(saveDisabled()).toBe(!named);
      }
      await save();
      expect([...new Set(asked)]).toEqual([CHATS]);
      expect(savedChoices()).toEqual([[chats.CHAT_DRAFT_PROJECT_ID, 'chatlab', 'chat-model', undefined, 'chat-agent']]);
      expect(Boolean(saved[0]?.execution.useDefaults)).toBe(steps.filter((step) => step !== 'confirm').at(-1) === 'on');
    });
  });
}

test('an edit of a Chats task keeps its thinking level while the server has not named the root, whatever the stored root lists', async () => {
  await withStoredChatsRoot('editor-stored-chats-variant', async ({ confirm }) => {
    config.useConfigStore.setState(({ directoryScoped }) => ({ directoryScoped: { ...directoryScoped, [directoryKey(CHATS)]: chatsCatalog(['high']) } }));
    await show({ projectId: chats.CHAT_DRAFT_PROJECT_ID, task: task({ providerID: 'chatlab', modelID: 'chat-model', variant: 'high', agent: 'chat-agent' }) });
    await confirm();
    await save();
    expect(savedChoices()).toEqual([[chats.CHAT_DRAFT_PROJECT_ID, 'chatlab', 'chat-model', 'high', 'chat-agent']]);
  });
});

// Last: the Chats folder it finds stays cached for the rest of the file.
test('Chats looks up its own folder, offers a retry when that fails, then lists its own models and agents', async () => {
  config.useConfigStore.setState(({ directoryScoped }) => ({
    directoryScoped: { ...directoryScoped, [directoryKey(CHATS)]: catalog([provider('chatlab', [model('chatlab', 'chat-model', 'chat-model', [])])], [agent('chat-agent', 'Chat agent')]) },
  }));
  answers.set(CHATS, { providerId: 'chatlab', modelId: 'chat-model', variant: null, agentName: 'chat-agent' });
  let reachable = false;
  const home = spyOn(client.opencodeClient, 'getFilesystemHomeInfo')
    .mockImplementation(async () => {
      if (!reachable) throw new Error('offline');
      return { home: '/home/me', chatsRoot: CHATS };
    });
  try {
    await show({ projectId: chats.CHAT_DRAFT_PROJECT_ID });
    expect(document.body.textContent).toContain('Couldn\'t load the models and agents for Chats.');
    expect(buttons('[data-slot="dropdown-menu-trigger"]').length).toBe(0);
    expect(saveDisabled()).toBe(true);
    expect(asked).toEqual([]);

    reachable = true;
    await press(byText('button', 'Try again'));
    expect(asked).toEqual([CHATS]);
    expect(buttons('[data-slot="dropdown-menu-trigger"]').some((node) => node.textContent?.includes('chat-model'))).toBe(true);
    await press(byText('[data-slot="dropdown-menu-trigger"]', 'Chat agent'));
    const listed = buttons('[role="menuitem"], [role="menuitemradio"]').map((node) => node.textContent?.trim());
    expect(listed.some((label) => label?.includes('Chat agent'))).toBe(true);
    expect(listed.some((label) => label?.includes('Alpha agent'))).toBe(false);
  } finally {
    home.mockRestore();
  }
});
