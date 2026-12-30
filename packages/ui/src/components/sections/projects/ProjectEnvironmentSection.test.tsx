import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';

const FAKE_VALUE = 'fake-secret-value-for-tests';

type Sent = { method: string; path: string; body: string };
type Held = { request: Sent; handle: () => Response; release: (response: Response) => void };

let ProjectEnvironmentSection: typeof import('./ProjectEnvironmentSection')['ProjectEnvironmentSection'];
let I18nProvider: typeof import('@/lib/i18n')['I18nProvider'];
let runtime: typeof import('@/lib/runtime-switch');
let dom: Window;
let root: Root;
let host: HTMLDivElement;
let sent: Sent[];
let held: Held[];
let secure: boolean;
let holdReads: boolean;
let holdWrites: boolean;
let failReads: boolean;
let abortWrites: boolean;
let oldServer: boolean;
let policyStatus: number;
let views: string[];
let runs: string[];
let originalRuntime: Parameters<typeof runtime.switchRuntimeEndpoint>[0];
const globals = new Map<string, PropertyDescriptor | undefined>();

type CommandStatus = { state: 'applied'; count: number };
const projects: Record<string, { names: string[]; secrets: string[]; command?: string; status?: CommandStatus }> = {};

const environmentOf = (id: string) => {
  const environment = { names: projects[id].names, command: projects[id].command ?? null, secrets: projects[id].secrets, agents: true, status: projects[id].status ?? null };
  return oldServer ? environment : { ...environment, canSaveSecrets: secure };
};

const applyList = (list: string[], patch: Record<string, string | null> | undefined) => Object.entries(patch ?? {})
  .reduce((names, [name, value]) => (value === null ? names.filter((entry) => entry !== name) : [...new Set([...names, name])]), list);

const serve = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const match = /^\/api\/environment\/projects\/([^/]+?)(\/reload)?$/.exec(url.pathname);
  if (url.pathname === '/api/openchamber/enterprise-policy') return Response.json({}, { status: policyStatus });
  if (!match) return Response.json([]);
  const request = { method, path: url.pathname, body: String(init?.body ?? '') };
  sent.push(request);
  const id = decodeURIComponent(match[1]);
  if (method === 'GET' && failReads) return Response.json({ error: 'unavailable' }, { status: 503 });
  if (method === 'PUT' && abortWrites) throw new DOMException('The operation was aborted.', 'AbortError');
  const handle = () => {
    if (method === 'PUT') {
      const patch = JSON.parse(request.body);
      if (patch.onlyNewSecrets && Object.keys(patch.secrets).some((name) => projects[id].secrets.includes(name))) {
        return Response.json({ error: 'already saved', code: 'secret_exists' }, { status: 409 });
      }
      projects[id].secrets = applyList(projects[id].secrets, patch.secrets);
      projects[id].names = applyList(projects[id].names, patch.variables);
      if (patch.command !== undefined) projects[id].command = patch.command ?? undefined;
      // As the route does: a variable or command change clears the last run's status.
      if (patch.variables !== undefined || patch.command !== undefined) projects[id].status = undefined;
    }
    if (method === 'POST') {
      runs.push(projects[id].command ?? '');
      projects[id].status = { state: 'applied', count: 1 };
    }
    return Response.json(environmentOf(id));
  };
  if ((method === 'GET' && holdReads) || (method !== 'GET' && holdWrites)) {
    return new Promise((resolve) => held.push({ request, handle, release: resolve }));
  }
  return handle();
};

// The server handles the requests waiting for it newest first, and their answers arrive in the order they were sent.
// views holds what the section showed after each answer.
const answerNewestFirst = async () => {
  while (held.length > 0) {
    const waiting = held.splice(0);
    const answers = [...waiting].reverse().map((entry) => entry.handle()).reverse();
    for (const [index, entry] of waiting.entries()) {
      await act(async () => entry.release(answers[index]));
      await settle();
      views.push(host.textContent ?? '');
    }
  }
};

const staysOnceShown = (name: string) => views.slice(Math.max(0, views.findIndex((view) => view.includes(name)))).every((view) => view.includes(name));

beforeEach(async () => {
  dom = new Window({ url: 'https://openchamber.test' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement, HTMLButtonElement: dom.HTMLButtonElement, SVGElement: dom.SVGElement,
    Document: dom.Document, Event: dom.Event, MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent,
    KeyboardEvent: dom.KeyboardEvent, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: serve,
  };
  for (const [name, value] of Object.entries(values)) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  sent = [];
  held = [];
  secure = true;
  holdReads = false;
  holdWrites = false;
  failReads = false;
  abortWrites = false;
  oldServer = false;
  policyStatus = 404;
  views = [];
  runs = [];
  projects.path_a = { names: ['A_ONLY'], secrets: ['A_TOKEN'] };
  projects.path_b = { names: ['B_ONLY'], secrets: ['B_TOKEN'] };
  ({ I18nProvider } = await import('@/lib/i18n'));
  ({ ProjectEnvironmentSection } = await import('./ProjectEnvironmentSection'));
  runtime = await import('@/lib/runtime-switch');
  originalRuntime = { apiBaseUrl: runtime.getRuntimeApiBaseUrl(), runtimeKey: runtime.getRuntimeKey() };
  const { createRoot } = await import('react-dom/client');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  for (const { release } of held) release(Response.json([]));
  runtime.switchRuntimeEndpoint(originalRuntime);
  await dom.happyDOM.close();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
});

const show = async (id: string) => act(async () => root.render(
  <I18nProvider>
    <ProjectEnvironmentSection projectRef={{ id, path: `/work/${id}` }} />
  </I18nProvider>,
));

const settle = async () => act(async () => { for (let turn = 0; turn < 10; turn += 1) await Promise.resolve(); });

// Resolving the home directory, on load and after a reconnect, writes a setting in the background after a debounce. That
// write reports to the same save status, so on a slow machine it can land in the middle of a test about the status.
const settleBackgroundSettingsWrite = async () => {
  const { ensureHomeDirectoryResolved } = await import('@/stores/useDirectoryStore');
  const { updateDesktopSettings } = await import('@/lib/persistence');
  await act(async () => {
    await ensureHomeDirectoryResolved();
    // With nothing to add, this waits for the pending write.
    await updateDesktopSettings({});
  });
};

const byLabel = <T extends Element = HTMLElement>(label: string) => host.querySelector<T & Element>(`[aria-label="${label}"]`);
const allByLabel = (label: string) => host.querySelectorAll(`[aria-label="${label}"]`);

const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

const buttonNamed = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === text);

const click = async (element: HTMLElement) => act(async () => { element.click(); });

test('switching projects and back shows one list of each kind, with only that project\'s names', async () => {
  for (const id of ['path_a', 'path_b', 'path_a']) {
    await show(id);
    await settle();
  }
  expect(allByLabel('Variable name')).toHaveLength(1);
  expect(allByLabel('Secret name')).toHaveLength(1);
  expect(host.textContent).toContain('A_TOKEN');
  expect(host.textContent).not.toContain('B_TOKEN');
  expect(host.textContent).not.toContain('B_ONLY');

  await click(byLabel('Remove A_TOKEN')!);
  await settle();
  expect(sent.filter((request) => request.method === 'PUT').map((request) => request.path)).toEqual(['/api/environment/projects/path_a']);
});

test('a save for the previous project that answers late leaves the open project\'s list, and its Remove stays on that project', async () => {
  await show('path_a');
  await settle();
  holdWrites = true;
  await click(byLabel('Remove A_TOKEN')!);
  await settle();
  expect(held).toHaveLength(1);

  holdWrites = false;
  await show('path_b');
  await settle();
  await act(async () => held.shift()!.release(Response.json(environmentOf('path_a'))));
  await settle();
  expect(host.textContent).toContain('B_TOKEN');
  expect(host.textContent).not.toContain('A_TOKEN');

  await click(byLabel('Remove B_TOKEN')!);
  await settle();
  expect(sent.filter((request) => request.method === 'PUT').map((request) => request.path).at(-1)).toBe('/api/environment/projects/path_b');
});

test('after the window reconnects to the same server over plain HTTP, an open Replace form closes and no value is sent', async () => {
  await show('path_a');
  await settle();
  await click(byLabel('Replace the value of A_TOKEN')!);
  await type(byLabel<HTMLInputElement>('New value for A_TOKEN')!, FAKE_VALUE);

  // Same server, new address: the phone left HTTPS for the LAN.
  secure = false;
  holdReads = true;
  await act(async () => runtime.switchRuntimeEndpoint({ apiBaseUrl: 'http://192.168.1.50:3000', runtimeKey: runtime.getRuntimeKey() }));
  await settle();
  const save = buttonNamed('Save');
  if (save) await click(save);
  await settle();
  expect(byLabel('New value for A_TOKEN')).toBeNull();
  expect(host.textContent).not.toContain('plain HTTP');

  holdReads = false;
  for (const { request, release } of held.splice(0)) if (request.method === 'GET') release(Response.json(environmentOf('path_a')));
  await settle();
  expect(host.textContent).toContain('This window reaches OpenChamber over plain HTTP');
  expect(byLabel('Replace the value of A_TOKEN')).toBeNull();
  expect(sent.some((request) => request.body.includes(FAKE_VALUE))).toBe(false);
});

test('shows neither value fields nor the plain-HTTP note until the server has answered', async () => {
  secure = false;
  holdReads = true;
  await show('path_a');
  await settle();
  expect(byLabel('Secret value')).toBeNull();
  expect(host.textContent).not.toContain('plain HTTP');

  for (const { release } of held.splice(0)) release(Response.json(environmentOf('path_a')));
  await settle();
  expect(byLabel('Secret value')).toBeNull();
  expect(host.textContent).toContain('This window reaches OpenChamber over plain HTTP');
});

const reconnect = async (apiBaseUrl: string) => {
  await act(async () => runtime.switchRuntimeEndpoint({ apiBaseUrl, runtimeKey: runtime.getRuntimeKey() }));
  await settle();
};

test('a section whose first read failed shows the saved command once the window reconnects, and offers no Save that would clear it', async () => {
  projects.path_a.command = 'direnv export json --fake';
  failReads = true;
  await show('path_a');
  await settle();
  failReads = false;
  await reconnect('https://other.test');

  expect(byLabel<HTMLInputElement>('Environment command')!.value).toBe('direnv export json --fake');
  expect(buttonNamed('Save')).toBeUndefined();
  expect(sent.filter((request) => request.method === 'PUT')).toEqual([]);
});

test('after a reconnect the command field shows the command the server now has, and keeps one the user is typing', async () => {
  projects.path_a.command = 'command-on-first-server';
  await show('path_a');
  await settle();
  projects.path_a.command = 'command-on-second-server';
  await reconnect('https://second.test');
  const field = byLabel<HTMLInputElement>('Environment command')!;
  expect(field.value).toBe('command-on-second-server');

  await type(field, 'command-the-user-types');
  projects.path_a.command = 'command-on-third-server';
  await reconnect('https://third.test');
  expect(byLabel<HTMLInputElement>('Environment command')!.value).toBe('command-the-user-types');
});

test('a save that answers after the window reconnected leaves the fields of the new connection', async () => {
  await show('path_a');
  await settle();
  holdWrites = true;
  await click(byLabel('Remove A_TOKEN')!);
  await settle();
  holdWrites = false;
  await reconnect('https://other.test');
  // The new connection's list does not wait for a request the old one may never answer.
  expect(byLabel('Secret value')).not.toBeNull();
  await act(async () => held.shift()!.release(Response.json(environmentOf('path_a'))));
  await settle();
  expect(byLabel('Secret value')).not.toBeNull();
});

const LOAD_FAILED = 'Couldn\'t read the saved variables. Reopen Settings to try again.';

test('a refresh that fails after a save keeps the list and the command being typed, and says the read failed', async () => {
  const { toast } = await import('@/components/ui');
  await show('path_a');
  await settle();
  holdWrites = true;
  await click(byLabel('Remove A_TOKEN')!);
  await settle();
  holdWrites = false;
  await reconnect('https://other.test');
  await type(byLabel<HTMLInputElement>('Environment command')!, 'command-the-user-types');

  // The save answers over the old connection, so the section reads again, and that read fails.
  failReads = true;
  const toastsBefore = toast.getToasts().length;
  await act(async () => held.shift()!.release(Response.json(environmentOf('path_a'))));
  await settle();
  expect(byLabel<HTMLInputElement>('Environment command')!.value).toBe('command-the-user-types');
  expect(host.textContent).toContain('A_ONLY');
  expect(host.textContent).not.toContain(LOAD_FAILED);
  expect(toast.getToasts().slice(toastsBefore).map((entry) => ('title' in entry ? entry.title : null))).toEqual([LOAD_FAILED]);
});

const submitOf = (field: HTMLElement) => field.closest('form')!.querySelector<HTMLButtonElement>('button[type="submit"]')!;

const addSecret = async (name: string) => {
  await type(byLabel<HTMLInputElement>('Secret name')!, name);
  await type(byLabel<HTMLInputElement>('Secret value')!, FAKE_VALUE);
  await click(submitOf(byLabel('Secret name')!));
  await settle();
};

test('a variable save the browser aborts says the variable was not saved', async () => {
  const { toast } = await import('@/components/ui');
  await show('path_a');
  await settle();
  abortWrites = true;
  const toastsBefore = toast.getToasts().length;
  await type(byLabel<HTMLInputElement>('Variable name')!, 'ABORTED_VARIABLE');
  await type(byLabel<HTMLInputElement>('Variable value')!, 'v');
  await click(submitOf(byLabel('Variable name')!));
  await settle();
  expect(toast.getToasts().slice(toastsBefore).map((entry) => ('title' in entry ? entry.title : null))).toEqual(['Couldn\'t save the variable.']);
});

test('a variable saved and a secret added right after it both stay listed, whichever the server would handle first', async () => {
  await show('path_a');
  await settle();
  holdWrites = true;
  await type(byLabel<HTMLInputElement>('Variable name')!, 'LATE_VARIABLE');
  await type(byLabel<HTMLInputElement>('Variable value')!, 'v');
  await click(submitOf(byLabel('Variable name')!));
  await settle();
  await addSecret('DEPLOY_TOKEN');
  await answerNewestFirst();
  expect(host.textContent).toContain('LATE_VARIABLE');
  expect(host.textContent).toContain('DEPLOY_TOKEN');
  expect(staysOnceShown('LATE_VARIABLE') && staysOnceShown('DEPLOY_TOKEN')).toBe(true);
});

test('a variable removed while the command runs leaves the status the server ends with', async () => {
  projects.path_a.command = 'direnv export json --fake';
  await show('path_a');
  await settle();
  holdWrites = true;
  await click(buttonNamed('Run again')!);
  await click(byLabel('Remove A_ONLY')!);
  await settle();
  await answerNewestFirst();
  expect(host.textContent?.includes('Last run added 1 variable.')).toBe(projects.path_a.status !== undefined);
  expect(host.textContent).not.toContain('A_ONLY');
});

test('a row removed while the reconnect read is pending stays removed once both have answered', async () => {
  await show('path_a');
  await settle();
  holdReads = true;
  await reconnect('https://other.test');
  holdReads = false;
  await click(byLabel('Remove A_TOKEN')!);
  await settle();
  expect(sent.filter((request) => request.method === 'PUT')).toHaveLength(1);

  await act(async () => held.shift()!.release(Response.json(environmentOf('path_a'))));
  await settle();
  expect(host.textContent).not.toContain('A_TOKEN');
  expect(projects.path_a.secrets).toEqual([]);
});

test('Run again while a save is pending starts at once, and nothing is sent for the project after switching away', async () => {
  projects.path_a.command = 'direnv export json --fake';
  await show('path_a');
  await settle();
  holdWrites = true;
  await click(byLabel('Remove A_ONLY')!);
  await click(buttonNamed('Run again')!);
  await settle();
  expect(sent.filter((request) => request.method === 'POST')).toHaveLength(1);

  await show('path_b');
  await settle();
  const sentBefore = sent.length;
  await answerNewestFirst();
  expect(sent.slice(sentBefore).filter((request) => request.path.includes('path_a'))).toEqual([]);
});

test('the run after a command save starts while the section is open, and nothing is sent once it closes', async () => {
  await show('path_a');
  await settle();
  holdWrites = true;
  await type(byLabel<HTMLInputElement>('Environment command')!, 'direnv export json --fake');
  await click(buttonNamed('Save')!);
  await click(byLabel('Remove A_ONLY')!);
  await settle();
  const commandSave = held.shift()!;
  await act(async () => commandSave.release(commandSave.handle()));
  await settle();
  expect(sent.filter((request) => request.method === 'POST')).toHaveLength(1);

  await act(async () => root.render(<I18nProvider><div /></I18nProvider>));
  const sentBefore = sent.length;
  await answerNewestFirst();
  expect(sent.slice(sentBefore)).toEqual([]);
});

test('two open copies of a project\'s section each run the command they saved, as soon as it is saved', async () => {
  const projectRef = { id: 'path_a', path: '/work/path_a' };
  await act(async () => root.render(
    <I18nProvider>
      <div data-copy="first"><ProjectEnvironmentSection projectRef={projectRef} /></div>
      <div data-copy="second"><ProjectEnvironmentSection projectRef={projectRef} /></div>
    </I18nProvider>,
  ));
  await settle();
  holdWrites = true;
  for (const copy of ['first', 'second']) {
    const section = host.querySelector(`[data-copy="${copy}"]`)!;
    await type(section.querySelector<HTMLInputElement>('[aria-label="Environment command"]')!, `${copy}-command`);
    await click([...section.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === 'Save')!);
  }
  await settle();
  const firstSave = held.shift()!;
  await act(async () => firstSave.release(firstSave.handle()));
  await settle();
  const firstRun = held.find((entry) => entry.request.method === 'POST');
  expect(firstRun).toBeDefined();
  held.splice(held.indexOf(firstRun!), 1);
  await act(async () => firstRun!.release(firstRun!.handle()));
  await settle();
  await answerNewestFirst();
  expect(runs).toEqual(['first-command', 'second-command']);
});

test('a secret added and one removed while an earlier save hangs show in the open list at once, and that save\'s late answer undoes neither', async () => {
  await show('path_a');
  await settle();
  holdWrites = true;
  await type(byLabel<HTMLInputElement>('Variable name')!, 'LATE_VARIABLE');
  await type(byLabel<HTMLInputElement>('Variable value')!, 'v');
  await click(submitOf(byLabel('Variable name')!));
  await settle();
  const late = held.shift()!;
  const answeredBeforeTheOthers = late.handle();
  holdWrites = false;
  await click(byLabel('Remove A_TOKEN')!);
  await settle();
  await addSecret('DEPLOY_TOKEN');
  expect(host.textContent).not.toContain('A_TOKEN');
  expect(host.textContent).toContain('DEPLOY_TOKEN');

  holdReads = true;
  await act(async () => late.release(answeredBeforeTheOthers));
  await settle();
  expect(host.textContent).not.toContain('A_TOKEN');
  expect(host.textContent).toContain('DEPLOY_TOKEN');
  holdReads = false;
  await answerNewestFirst();
  expect(host.textContent).not.toContain('A_TOKEN');
  expect(host.textContent).toContain('DEPLOY_TOKEN');
  expect(host.textContent).toContain('LATE_VARIABLE');
});

test('adding a secret saved elsewhere since the list loaded changes nothing, says to replace it, and lists it', async () => {
  const { toast } = await import('@/components/ui');
  await show('path_a');
  await settle();
  projects.path_a.secrets = ['A_TOKEN', 'DEPLOY_TOKEN'];
  const toastsBefore = toast.getToasts().length;
  await addSecret('DEPLOY_TOKEN');
  expect(toast.getToasts().slice(toastsBefore).map((entry) => ('title' in entry ? entry.title : null))).toEqual(['DEPLOY_TOKEN is already saved. To change it, use "Replace value" next to its name.']);
  expect(byLabel('Replace the value of DEPLOY_TOKEN')).not.toBeNull();
});

test('a secret save that answers late leaves the command saved after it', async () => {
  projects.path_a.command = 'command-before';
  await show('path_a');
  await settle();
  holdWrites = true;
  await click(byLabel('Remove A_TOKEN')!);
  await settle();
  const answeredBeforeTheCommand = environmentOf('path_a');
  holdWrites = false;
  await type(byLabel<HTMLInputElement>('Environment command')!, 'command-after');
  await click(buttonNamed('Save')!);
  await settle();
  expect(byLabel<HTMLInputElement>('Environment command')!.value).toBe('command-after');

  await act(async () => held.shift()!.release(Response.json(answeredBeforeTheCommand)));
  await settle();
  expect(byLabel<HTMLInputElement>('Environment command')!.value).toBe('command-after');
  expect(buttonNamed('Save')).toBeUndefined();
});

test('a save that answers after the section closed reads and runs nothing, and still ends the save', async () => {
  const { getSettingsSaveState } = await import('@/lib/persistence');
  await show('path_a');
  await settle();
  await settleBackgroundSettingsWrite();
  holdWrites = true;
  await type(byLabel<HTMLInputElement>('Environment command')!, 'command-after');
  await click(buttonNamed('Save')!);
  await settle();
  expect(getSettingsSaveState()).toBe('saving');
  await act(async () => root.render(<I18nProvider><div /></I18nProvider>));
  const sentBefore = sent.length;

  await act(async () => held.shift()!.release(Response.json(environmentOf('path_a'))));
  await settle();
  expect(sent.slice(sentBefore)).toEqual([]);
  expect(getSettingsSaveState()).toBe('idle');
});

test('a reconnect drops what was typed for Add and Replace, secrets and variables alike', async () => {
  await show('path_a');
  await settle();
  await type(byLabel<HTMLInputElement>('Variable name')!, 'TYPED_VARIABLE');
  await type(byLabel<HTMLInputElement>('Variable value')!, 'typed');
  await type(byLabel<HTMLInputElement>('Secret name')!, 'TYPED_SECRET');
  await type(byLabel<HTMLInputElement>('Secret value')!, FAKE_VALUE);
  await click(byLabel('Replace the value of A_TOKEN')!);
  await type(byLabel<HTMLInputElement>('New value for A_TOKEN')!, FAKE_VALUE);

  await reconnect('https://other.test');
  expect(byLabel<HTMLInputElement>('Variable name')!.value).toBe('');
  expect(byLabel<HTMLInputElement>('Variable value')!.value).toBe('');
  expect(byLabel<HTMLInputElement>('Secret name')!.value).toBe('');
  expect(byLabel<HTMLInputElement>('Secret value')!.value).toBe('');
  expect(byLabel('New value for A_TOKEN')).toBeNull();
});

test('says nothing is saved yet only once the server has answered', async () => {
  projects.path_a = { names: [], secrets: [] };
  holdReads = true;
  await show('path_a');
  await settle();
  expect(host.textContent).not.toContain('No saved secrets yet.');
  expect(host.textContent).not.toContain('No variables yet.');

  for (const { release } of held.splice(0)) release(Response.json(environmentOf('path_a')));
  await settle();
  expect(host.textContent).toContain('No saved secrets yet.');
  expect(host.textContent).toContain('No variables yet.');
});

test('a server that does not say whether it can save secrets gets its own note, not the plain-HTTP one', async () => {
  oldServer = true;
  await show('path_a');
  await settle();
  expect(host.textContent).toContain('older OpenChamber');
  expect(host.textContent).not.toContain('plain HTTP');
  expect(byLabel('Secret value')).toBeNull();
  expect(byLabel('Replace the value of A_TOKEN')).toBeNull();
  expect(byLabel('Remove A_TOKEN')).not.toBeNull();
});

test('a secret sent over the relay without an answer reads as unconfirmed and lists what the server stored, and one never sent reads as not saved', async () => {
  const { toast } = await import('@/components/ui');
  const { provideSideRelay } = await import('@/lib/relay/side-relay');
  const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
  let opens = true;
  provideSideRelay(async () => ({
    openRelay: async () => {
      if (!opens) throw new Error('the relay is out of reach');
      return {
        client: { fetch: async () => {
          projects.path_a.secrets = [...projects.path_a.secrets, 'DEPLOY_TOKEN'];
          throw new Error('the relay dropped');
        } },
        close: () => undefined,
      };
    },
  }));
  try {
    secure = false;
    await show('path_a');
    await settle();
    const toastsBefore = toast.getToasts().length;
    const titles = () => toast.getToasts().slice(toastsBefore).map((entry) => ('title' in entry ? entry.title : null));
    await addSecret('DEPLOY_TOKEN');
    await settle();
    expect(titles()).toEqual(['Sending was not confirmed']);
    expect(byLabel('Replace the value of DEPLOY_TOKEN')).not.toBeNull();

    opens = false;
    await addSecret('OTHER_TOKEN');
    await settle();
    expect(titles()).toHaveLength(2);
    expect(titles()).toContain("Couldn't save the secret.");
    expect(sent.some((request) => request.body.includes(FAKE_VALUE))).toBe(false);
  } finally {
    provideSideRelay(async () => null);
    useEnterprisePolicyStore.getState().resetForRuntime();
  }
});

test('while the policy cannot be read the secret fields and the note stay away, and the fields come once it can', async () => {
  const { provideSideRelay } = await import('@/lib/relay/side-relay');
  const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
  provideSideRelay(async () => ({ openRelay: async () => { throw new Error('not opened here'); } }));
  jest.useFakeTimers();
  try {
    secure = false;
    policyStatus = 503;
    await show('path_a');
    await settle();
    expect(byLabel('Secret value')).toBeNull();
    expect(host.textContent).not.toContain('plain HTTP');
    policyStatus = 404;
    await act(async () => { jest.advanceTimersByTime(2_000); });
    await settle();
    expect(byLabel('Secret value')).not.toBeNull();
  } finally {
    jest.useRealTimers();
    provideSideRelay(async () => null);
    useEnterprisePolicyStore.getState().resetForRuntime();
  }
});
