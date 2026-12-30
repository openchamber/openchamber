import { afterAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  Event: browser.Event, FocusEvent: browser.FocusEvent,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement, HTMLTextAreaElement: browser.HTMLTextAreaElement,
  HTMLFormElement: browser.HTMLFormElement, customElements: browser.customElements,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

const catalog = [
  { event: 'PreToolUse', blocking: true, experimental: false, matcherTarget: 'tool' },
  { event: 'SessionStart', blocking: false, experimental: true, matcherTarget: null },
  { event: 'Stop', blocking: false, experimental: true, matcherTarget: null },
];

type TestHook = {
  id: string;
  name: string;
  event: string;
  matcher: string;
  command: string;
  timeoutMs: number;
  enabled: boolean;
  scope?: string;
  approved?: boolean;
};

type HooksTestState = {
  version: number;
  events: typeof catalog;
  approvals: { status: 'ok' };
  global: { status: 'ok'; revision: string; hooks: TestHook[] };
  project?: {
    id: string;
    path: string;
    file: string;
    scope: { status: 'ok'; revision: string; hooks: TestHook[] };
  };
};

type RecordedRequest = {
  pathname: string;
  method: string;
  search: string;
  body: { revision?: string; hooks?: TestHook[]; approveIds?: string[] } | null;
};

type DeferredRelease = { current: (() => void) | null };

type FetchOverride = (request: {
  url: URL;
  method: string;
  body: { revision?: string; hooks?: TestHook[]; approveIds?: string[] } | null;
}) => Promise<Response> | Response | null;

const hook = (overrides: Partial<TestHook> = {}): TestHook => ({
  id: 'h1',
  name: 'Guard',
  event: 'PreToolUse',
  matcher: '^bash$',
  command: 'exit 0',
  timeoutMs: 60_000,
  enabled: true,
  scope: 'global',
  approved: false,
  ...overrides,
});

const stateFor = (hooks: TestHook[], project?: HooksTestState['project']): HooksTestState => {
  const state: HooksTestState = {
    version: 1,
    events: catalog,
    approvals: { status: 'ok' },
    global: { status: 'ok', revision: 'global1', hooks },
  };
  if (project) state.project = project;
  return state;
};

const projectState = (id: string, path: string, hooks: TestHook[]): HooksTestState => stateFor([], {
  id,
  path,
  file: '.openchamber/project.json',
  scope: { status: 'ok', revision: `${id}-rev`, hooks: hooks.map((entry) => ({ ...entry, scope: 'project' })) },
});

let state: HooksTestState = stateFor([hook()]);
let fetchOverride: FetchOverride | null = null;

const requests: RecordedRequest[] = [];
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  const method = init?.method ?? 'GET';
  const body: { revision?: string; hooks?: TestHook[]; approveIds?: string[] } | null = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.pathname !== '/api/hooks') {
    if (url.pathname === '/api/fs/home') return Response.json({ home: '/home/test', chatsRoot: '/chats' });
    if (url.pathname === '/api/session') return Response.json({ data: [], cursor: {} });
    if (url.pathname === '/api/location') return Response.json({ directory: '/test', project: { directory: '/test' } });
    return Response.json({});
  }
  requests.push({ pathname: url.pathname, method, search: url.search, body });
  if (fetchOverride) {
    const overridden = fetchOverride({ url, method, body });
    if (overridden) return overridden;
  }
  if (method === 'GET') return Response.json(state);
  if (method === 'PUT' && body?.hooks) {
    const query = new URLSearchParams(url.search);
    const scope = query.get('scope');
    const approvedIds = new Set(body.approveIds ?? []);
    if (scope === 'project') {
      state = {
        ...state,
        project: {
          id: query.get('projectId') ?? 'p1',
          path: '/repo',
          file: '.openchamber/project.json',
          scope: { status: 'ok', revision: 'project2', hooks: body.hooks.map((entry) => ({ ...entry, scope: 'project', approved: approvedIds.has(entry.id) })) },
        },
      };
    } else {
      state = {
        ...state,
        global: { status: 'ok', revision: 'global2', hooks: body.hooks.map((entry) => ({ ...entry, scope: 'global', approved: approvedIds.has(entry.id) })) },
      };
    }
    return Response.json(state);
  }
  throw new Error(`Unexpected method: ${method}`);
});

const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { testThemeContext } = await import('@/contexts/testing/appContexts');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { selectSettingsTarget } = await import('@/lib/settings/machine-target');
const { HooksPage } = await import('./HooksPage');

const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);

afterAll(async () => {
  await act(async () => root.unmount());
  fetchSpy.mockRestore();
  browser.close();
});

const flush = async () => {
  for (let index = 0; index < 10; index += 1) {
    await act(async () => { await Promise.resolve(); });
  }
};

let renderKey = 0;

const renderPage = async () => {
  renderKey += 1;
  await act(async () => {
    root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={testThemeContext}>
          <HooksPage key={renderKey} />
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    );
  });
  await flush();
};

const buttonsWithText = (text: string) => [...document.body.querySelectorAll('button')].filter((button) => button.textContent?.trim() === text);

const setFieldValue = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
};

const showGlobal = async (hooks: TestHook[]) => {
  fetchOverride = null;
  state = stateFor(hooks);
  await act(async () => {
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    selectSettingsTarget('opencode', null, null);
  });
  requests.length = 0;
  await renderPage();
};

const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');

const editCommand = async (value: string) => {
  const editButton = document.querySelector<HTMLButtonElement>('[data-hook-id="h1"] button');
  if (!editButton) throw new Error('Hook row button missing');
  await act(async () => editButton.click());
  const command = document.querySelector('#hook-editor-command');
  if (!(command instanceof HTMLTextAreaElement)) throw new Error('Editor command missing');
  await act(async () => setFieldValue(command, value));
};

const submitEditor = async () => {
  const form = dialog()?.querySelector('form');
  if (!form) throw new Error('Editor form missing');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();
};

const conflict = () => Response.json({ code: 'hooks_conflict', error: 'Hooks conflict' }, { status: 409 });

test('rejects a snapshot without a usable revision', async () => {
  await showGlobal([hook()]);
  state.global.revision = '';
  await renderPage();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Couldn't load hooks");
  expect(buttonsWithText('Add hook')).toHaveLength(0);
});

test('a stale toggle refreshes the whole list and retries only on a new click', async () => {
  await showGlobal([hook({ approved: true })]);
  state.global = { status: 'ok', revision: 'newer', hooks: [hook({ approved: true }), hook({ id: 'h2', name: 'Added elsewhere' })] };
  fetchOverride = ({ method }) => method === 'PUT' ? conflict() : null;
  const toggle = () => document.querySelector<HTMLElement>('[data-hook-id="h1"] [role="switch"]');
  await act(async () => toggle()?.click());
  await flush();
  expect(requests.map(({ method }) => method)).toEqual(['GET', 'PUT', 'GET']);
  expect(document.body.textContent).toContain('Added elsewhere');
  fetchOverride = null;
  await act(async () => toggle()?.click());
  await flush();
  const puts = requests.filter(({ method }) => method === 'PUT');
  expect(puts.map(({ body }) => body?.revision)).toEqual(['global1', 'newer']);
  expect(puts[1]?.body?.hooks?.map(({ id }) => id)).toEqual(['h1', 'h2']);
});

test('keeps a conflicting draft for copying without recreating a deleted hook', async () => {
  await showGlobal([hook({ approved: true })]);
  await editCommand('my changes');
  state.global = { status: 'ok', revision: 'removed', hooks: [] };
  fetchOverride = ({ method }) => method === 'PUT' ? conflict() : null;
  await submitEditor();
  expect(dialog()?.querySelector('textarea')?.value).toBe('my changes');
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('User');
  expect(dialog()?.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(true);
  await submitEditor();
  expect(requests.map(({ method }) => method)).toEqual(['GET', 'PUT', 'GET']);
  expect(document.querySelector('[data-hook-id="h1"]')).toBeNull();
});

test('a failed approval write replaces the approved row with the saved unapproved command', async () => {
  await showGlobal([hook({ approved: true })]);
  await editCommand('edited');
  state.global = { status: 'ok', revision: 'partial', hooks: [hook({ command: 'edited' })] };
  fetchOverride = ({ method }) => method === 'PUT' ? Response.json({ error: 'Approval failed' }, { status: 500 }) : null;
  await submitEditor();
  const row = document.querySelector('[data-hook-id="h1"]');
  expect(row?.textContent).toContain('Needs approval');
  expect(row?.textContent).toContain('edited');
  expect(dialog()?.querySelector('textarea')?.value).toBe('edited');
  await submitEditor();
  expect(requests.map(({ method }) => method)).toEqual(['GET', 'PUT', 'GET']);
});

test('a failed refresh closes the approval dialog and disables writes until a fresh read succeeds', async () => {
  await showGlobal([hook()]);
  await act(async () => buttonsWithText('Approve all')[0].click());
  fetchOverride = ({ method }) => method === 'PUT' ? conflict() : Response.json({ error: 'offline' }, { status: 503 });
  await act(async () => buttonsWithText('Approve all').at(-1)?.click());
  await flush();
  expect(dialog()).toBeNull();
  expect(buttonsWithText('Add hook')).toHaveLength(0);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('offline');
  state.global = { status: 'ok', revision: 'fresh', hooks: [hook({ command: 'changed elsewhere' })] };
  fetchOverride = null;
  await act(async () => buttonsWithText('Retry')[0].click());
  await flush();
  expect(dialog()).toBeNull();
  await act(async () => buttonsWithText('Approve all')[0].click());
  expect(dialog()?.textContent).toContain('changed elsewhere');
  await act(async () => buttonsWithText('Approve all').at(-1)?.click());
  expect(requests.at(-1)?.body?.revision).toBe('fresh');
});

test('single approval identifies the selected command, even for duplicate hook names', async () => {
  await showGlobal([hook(), hook({ id: 'h2', command: 'selected\ncommand' })]);
  const actions = document.querySelector<HTMLButtonElement>('[data-hook-id="h2"] [aria-label="Actions for Guard"]');
  if (!actions) throw new Error('Missing row actions');
  await act(async () => actions.click());
  await flush();
  const approve = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === 'Approve');
  if (!approve) throw new Error('Missing approval action');
  await act(async () => approve.click());
  expect(dialog()?.textContent).toContain('User');
  expect(dialog()?.querySelector('pre')?.textContent).toBe('selected\ncommand');
  expect(dialog()?.textContent).not.toContain('exit 0');
  await act(async () => buttonsWithText('Approve')[0].click());
  expect(requests.at(-1)?.body?.approveIds).toEqual(['h2']);
});

test('the project confirmation shows every full command and discards stale bulk consent', async () => {
  const command = `printf '${'a'.repeat(200)}'\nexit `;
  state = projectState('p1', '/repo-a', [hook({ command: `${command}0` }), hook({ id: 'h2', command: `${command}1` }), hook({ id: 'h3', approved: true })]);
  fetchOverride = null;
  await act(async () => {
    useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo-a' }], activeProjectId: 'p1' });
    selectSettingsTarget('opencode', null, '/repo-a');
  });
  await renderPage();
  await act(async () => buttonsWithText('Project')[0].click());
  await act(async () => buttonsWithText('Approve all')[0].click());
  expect(dialog()?.textContent).toContain('Project');
  expect(dialog()?.textContent).toContain('/repo-a');
  expect([...document.querySelectorAll('[data-slot="dialog-content"] pre')].map((pre) => pre.textContent)).toEqual([`${command}0`, `${command}1`]);
  state = projectState('p1', '/repo-a', [hook({ command: 'changed elsewhere' })]);
  state.project!.scope.revision = 'changed';
  fetchOverride = ({ method }) => method === 'PUT' ? conflict() : null;
  await act(async () => buttonsWithText('Approve all').at(-1)?.click());
  await flush();
  expect(dialog()).toBeNull();
  expect(document.body.textContent).toContain('changed elsewhere');
  expect(requests.filter(({ method }) => method === 'PUT').at(-1)?.body?.approveIds).toEqual(['h1', 'h2']);
});

test('locks all editor fields during a slow save', async () => {
  await showGlobal([hook({ approved: true })]);
  await editCommand('edited');
  const release: DeferredRelease = { current: null };
  fetchOverride = ({ method }) => method === 'PUT' ? new Promise<Response>((resolve) => {
    release.current = () => resolve(Response.json(state));
  }) : null;
  try {
    await submitEditor();
    expect(release.current).not.toBeNull();
    for (const field of ['#hook-editor-command', '#hook-editor-name', '#hook-editor-matcher', '#hook-editor-timeout', '#hook-editor-event', '[role="switch"]']) {
      const control = dialog()?.querySelector<HTMLElement>(field);
      if (!control) throw new Error(`Missing field: ${field}`);
      expect(control.hasAttribute('disabled') || control.getAttribute('aria-disabled') === 'true').toBe(true);
    }
  } finally {
    await act(async () => release.current?.());
    fetchOverride = null;
  }
});

test('groups hooks by package with a custom fallback group', async () => {
  requests.length = 0;
  fetchOverride = null;
  await act(async () => {
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    selectSettingsTarget('opencode', null, null);
  });
  state = stateFor([
    hook({ id: 'rg-1', name: 'repo-guard (PreToolUse)', approved: true }),
    hook({ id: 'rg-2', name: 'repo-guard (SessionStart)', event: 'SessionStart', approved: true }),
    hook({ id: 'rg-3', name: 'repo-guard (SubagentStart)', event: 'SubagentStart', approved: true }),
    hook({ id: 'am-1', name: 'agent-memory (Stop)', event: 'Stop', approved: true }),
    hook({ id: 'custom-1', name: 'Lint first', approved: true }),
  ]);
  state.events = [...catalog, { event: 'SubagentStart', blocking: false, experimental: true, matcherTarget: 'agent' }];
  await renderPage();

  const groups = [...document.body.querySelectorAll<HTMLElement>('[data-hook-group]')];
  expect(groups.map((group) => group.getAttribute('data-hook-group'))).toEqual([
    'package:repo-guard',
    'package:agent-memory',
    'custom',
  ]);
  expect(groups[0]?.textContent).toContain('repo-guard');
  expect(groups[0]?.textContent).toContain('Hooks: 3');
  expect(groups[0]?.querySelectorAll('[data-hook-id]')).toHaveLength(3);
  expect(groups[0]?.querySelector('[data-hook-id="rg-3"]')?.textContent).toContain('SubagentStart');
  expect(groups[1]?.textContent).toContain('agent-memory');
  expect(groups[1]?.textContent).toContain('Hooks: 1');
  expect(groups[2]?.textContent).toContain('Custom');
  expect(groups[2]?.textContent).toContain('Lint first');
});

test('lists hooks with their approval state and approves all through the dialog', async () => {
  requests.length = 0;
  fetchOverride = null;
  await act(async () => {
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    selectSettingsTarget('opencode', null, null);
  });
  state = stateFor([hook()]);
  await renderPage();

  expect(document.body.textContent).toContain('Guard');
  expect(document.body.textContent).toContain('Needs approval');
  const approveAllButtons = buttonsWithText('Approve all');
  expect(approveAllButtons.length).toBeGreaterThan(0);
  await act(async () => approveAllButtons[0].click());

  expect(dialog()?.textContent).toContain('Allow "Guard" to run its command on PreToolUse?');
  expect(dialog()?.textContent).toContain('User');
  expect(dialog()?.querySelector('pre')?.textContent).toBe('exit 0');
  const confirmButtons = buttonsWithText('Approve all');
  await act(async () => confirmButtons[confirmButtons.length - 1].click());
  await flush();

  const put = requests.filter((entry) => entry.method === 'PUT').at(-1);
  expect(put?.search).toBe('?scope=global');
  expect(put?.body).toEqual({
    revision: 'global1',
    hooks: [{ id: 'h1', name: 'Guard', event: 'PreToolUse', matcher: '^bash$', command: 'exit 0', timeoutMs: 60_000, enabled: true }],
    approveIds: ['h1'],
  });
  expect(document.body.textContent).not.toContain('Needs approval');
});

test('creates a hook from the editor dialog with approval and toggles it off with approval', async () => {
  requests.length = 0;
  fetchOverride = null;
  await act(async () => {
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    selectSettingsTarget('opencode', null, null);
  });
  state = stateFor([hook({ approved: true })]);
  await renderPage();

  const addButtons = buttonsWithText('Add hook');
  expect(addButtons.length).toBe(1);
  await act(async () => addButtons[0].click());

  const nameInput = document.querySelector('#hook-editor-name');
  const commandInput = document.querySelector('#hook-editor-command');
  if (!(nameInput instanceof HTMLInputElement) || !(commandInput instanceof HTMLTextAreaElement)) throw new Error('Editor fields missing');
  await act(async () => setFieldValue(nameInput, 'Lint first'));
  await act(async () => setFieldValue(commandInput, 'npm test'));

  const form = document.querySelector('[data-slot="dialog-content"] form');
  if (!(form instanceof HTMLFormElement)) throw new Error('Editor form missing');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();

  const createPut = requests.filter((entry) => entry.method === 'PUT').at(-1);
  expect(createPut?.body?.hooks).toHaveLength(2);
  expect(createPut?.body?.hooks?.[1]).toMatchObject({
    name: 'Lint first',
    event: 'PreToolUse',
    command: 'npm test',
    timeoutMs: 60_000,
    enabled: true,
  });
  expect(createPut?.body?.approveIds).toEqual([createPut?.body?.hooks?.[1].id]);
  expect(document.body.textContent).toContain('Lint first');

  const switches = [...document.body.querySelectorAll<HTMLElement>('[role="switch"]')];
  expect(switches).toHaveLength(2);
  await act(async () => switches[0].click());
  await flush();
  const togglePut = requests.filter((entry) => entry.method === 'PUT').at(-1);
  expect(togglePut?.body?.revision).toBe('global2');
  expect(togglePut?.body?.approveIds).toEqual(['h1']);
  expect(togglePut?.body?.hooks?.[0]).toMatchObject({ id: 'h1', enabled: false });
});

test('switching projects never exposes or saves the previous project hooks', async () => {
  requests.length = 0;
  fetchOverride = null;
  const stateA = projectState('p1', '/repo-a', [hook({ id: 'a1', name: 'Project A hook', approved: true })]);
  const stateB = projectState('p2', '/repo-b', [hook({ id: 'b1', name: 'Project B hook', approved: true })]);
  state = stateA;
  await act(async () => {
    useProjectsStore.setState({
      projects: [{ id: 'p1', path: '/repo-a' }, { id: 'p2', path: '/repo-b' }],
      activeProjectId: 'p1',
    });
    selectSettingsTarget('opencode', null, '/repo-a');
  });

  let p2Requests = 0;
  let releaseSlowP2: (() => void) | null = null;
  fetchOverride = ({ url, method, body }) => {
    if (method === 'GET') {
      const projectId = new URLSearchParams(url.search).get('projectId');
      if (projectId === 'p2') {
        p2Requests += 1;
        if (p2Requests === 1) {
          return new Promise<Response>((resolve) => {
            releaseSlowP2 = () => resolve(Response.json(stateB));
          });
        }
        return Response.json(stateB);
      }
      return Response.json(stateA);
    }
    if (method === 'PUT') {
      const query = new URLSearchParams(url.search);
      const hooks = (body?.hooks ?? []).map((entry) => ({ ...entry, scope: 'project', approved: true }));
      return Response.json({
        ...stateB,
        project: { ...stateB.project!, id: query.get('projectId') ?? 'p2', scope: { status: 'ok', revision: 'p2-updated', hooks } },
      });
    }
    return null;
  };

  const { SettingsView } = await import('@/components/views/SettingsView');
  const { useUIStore } = await import('@/stores/useUIStore');
  await act(async () => {
    useUIStore.setState({ settingsPage: 'hooks' });
    root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={testThemeContext}>
          <SettingsView forceMobile initialMobileStage="page-content" visiblePageSlugs={['hooks']} />
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    );
  });
  await flush();
  const projectButtons = buttonsWithText('Project');
  expect(projectButtons.length).toBeGreaterThan(0);
  await act(async () => projectButtons[0].click());
  await flush();
  expect(document.body.textContent).toContain('Project A hook');

  const editButton = document.querySelector<HTMLButtonElement>('[data-hook-id="a1"] button');
  if (!editButton) throw new Error('Hook row button missing');
  await act(async () => editButton.click());
  expect(document.querySelector('[data-slot="dialog-content"]')).not.toBeNull();

  await act(async () => {
    selectSettingsTarget('opencode', null, '/repo-b');
  });
  await flush();
  expect(document.body.textContent).not.toContain('Project A hook');
  expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();
  expect(buttonsWithText('Add hook')).toHaveLength(0);

  await act(async () => {
    selectSettingsTarget('opencode', null, '/repo-a');
  });
  await flush();
  expect(document.body.textContent).toContain('Project A hook');

  await act(async () => releaseSlowP2?.());
  await flush();
  expect(document.body.textContent).toContain('Project A hook');
  expect(document.body.textContent).not.toContain('Project B hook');

  await act(async () => {
    selectSettingsTarget('opencode', null, '/repo-b');
  });
  await flush();
  expect(document.body.textContent).toContain('Project B hook');

  const switches = [...document.body.querySelectorAll<HTMLElement>('[role="switch"]')];
  expect(switches).toHaveLength(1);
  await act(async () => switches[0].click());
  await flush();

  const put = requests.filter((entry) => entry.method === 'PUT').at(-1);
  expect(put?.search).toBe('?scope=project&projectId=p2');
  expect(put?.body?.revision).toBe('p2-rev');
  expect(put?.body?.hooks?.map((entry) => entry.id)).toEqual(['b1']);
  expect(put?.body?.hooks?.[0]).toMatchObject({ id: 'b1', enabled: false });
});

test('keeps the project selector reachable after choosing the global target', async () => {
  requests.length = 0;
  fetchOverride = null;
  await act(async () => {
    useProjectsStore.setState({
      projects: [{ id: 'p1', path: '/repo-a' }],
      activeProjectId: 'p1',
    });
    selectSettingsTarget('opencode', null, '/repo-a');
  });
  state = stateFor([hook({ approved: true })]);
  await renderPage();

  expect(document.body.querySelector('[aria-label="Switch project"]')).not.toBeNull();

  await act(async () => {
    selectSettingsTarget('opencode', null, null);
  });
  await flush();
  expect(document.body.querySelector('[aria-label="Switch project"]')).not.toBeNull();
});

test('preserves a non-whole timeout value when editing a hook', async () => {
  requests.length = 0;
  fetchOverride = null;
  await act(async () => {
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    selectSettingsTarget('opencode', null, null);
  });
  state = stateFor([hook({ timeoutMs: 1500, approved: true })]);
  await renderPage();

  const editButton = document.querySelector<HTMLButtonElement>('[data-hook-id="h1"] button');
  if (!editButton) throw new Error('Hook row button missing');
  await act(async () => editButton.click());

  const timeoutInput = document.querySelector('#hook-editor-timeout');
  const nameInput = document.querySelector('#hook-editor-name');
  if (!(timeoutInput instanceof HTMLInputElement) || !(nameInput instanceof HTMLInputElement)) throw new Error('Editor fields missing');
  expect(timeoutInput.value).toBe('1.5');
  await act(async () => setFieldValue(nameInput, 'Guard renamed'));

  const form = document.querySelector('[data-slot="dialog-content"] form');
  if (!(form instanceof HTMLFormElement)) throw new Error('Editor form missing');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();

  const put = requests.filter((entry) => entry.method === 'PUT').at(-1);
  expect(put?.body?.hooks?.[0]).toMatchObject({ name: 'Guard renamed', timeoutMs: 1500 });
});

test('disables hook editing and adding while a save is in flight', async () => {
  requests.length = 0;
  await act(async () => {
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    selectSettingsTarget('opencode', null, null);
  });
  state = stateFor([hook({ approved: true })]);
  const releaseRef: DeferredRelease = { current: null };
  fetchOverride = ({ method }) => {
    if (method !== 'PUT') return null;
    return new Promise<Response>((resolve) => {
      releaseRef.current = () => resolve(Response.json(state));
    });
  };
  await renderPage();

  const switches = [...document.body.querySelectorAll<HTMLElement>('[role="switch"]')];
  await act(async () => switches[0].click());
  await flush();
  const release = releaseRef.current;
  if (!release) throw new Error('PUT did not start');
  expect(buttonsWithText('Add hook')[0]?.disabled).toBe(true);
  expect(document.querySelector<HTMLButtonElement>('[data-hook-id="h1"] button')?.disabled).toBe(true);
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Actions for Guard"]')?.disabled).toBe(true);

  await act(async () => { release(); });
  await flush();
  fetchOverride = null;
  expect(buttonsWithText('Add hook')[0]?.disabled).toBe(false);
});

test('resets project scope when the selected target has no project', async () => {
  requests.length = 0;
  fetchOverride = null;
  state = projectState('p1', '/repo-a', [hook({ id: 'p1h', name: 'Project A hook', approved: true })]);
  await act(async () => {
    useProjectsStore.setState({
      projects: [{ id: 'p1', path: '/repo-a' }],
      activeProjectId: 'p1',
    });
    selectSettingsTarget('opencode', null, '/repo-a');
  });
  await renderPage();

  const projectButtons = buttonsWithText('Project');
  await act(async () => projectButtons[0].click());
  await flush();
  expect(document.body.textContent).toContain('Project A hook');

  await act(async () => {
    selectSettingsTarget('opencode', null, null);
  });
  await flush();
  await act(async () => {
    selectSettingsTarget('opencode', null, '/repo-a');
  });
  await flush();
  expect(document.body.textContent).not.toContain('Project A hook');

  const projectButtonsAgain = buttonsWithText('Project');
  await act(async () => projectButtonsAgain[0].click());
  await flush();
  expect(document.body.textContent).toContain('Project A hook');
});
