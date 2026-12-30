import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';

const FAKE_VALUE = 'fake-secret-value-for-tests';

type Sent = { method: string; origin: string; path: string; body: string };
type Held = { request: Sent; handle: () => Response; release: (response: Response) => void };

let EnvironmentVariablesSettings: typeof import('./EnvironmentVariablesSettings')['EnvironmentVariablesSettings'];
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
type StoredEnvironment = { names: string[]; secrets: string[] };
let stored: StoredEnvironment;
let originalRuntime: Parameters<typeof runtime.switchRuntimeEndpoint>[0];
const globals = new Map<string, PropertyDescriptor | undefined>();

const environmentOf = () => (oldServer
  ? { names: stored.names, secrets: stored.secrets }
  : { names: stored.names, secrets: stored.secrets, canSaveSecrets: secure });

const applyList = (list: string[], patch: Record<string, string | null> | undefined) => Object.entries(patch ?? {})
  .reduce((names, [name, value]) => (value === null ? names.filter((entry) => entry !== name) : [...new Set([...names, name])]), list);

const serve = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (url.pathname === '/api/openchamber/enterprise-policy') return Response.json({}, { status: policyStatus });
  if (url.pathname !== '/api/environment') return Response.json([]);
  const request = { method, origin: url.origin, path: url.pathname, body: String(init?.body ?? '') };
  sent.push(request);
  if (method === 'GET' && failReads) return Response.json({ error: 'unavailable' }, { status: 503 });
  if (method === 'PUT' && abortWrites) throw new DOMException('The operation was aborted.', 'AbortError');
  const handle = () => {
    if (method === 'PUT') {
      const patch = JSON.parse(request.body);
      if (patch.onlyNewSecrets && Object.keys(patch.secrets).some((name) => stored.secrets.includes(name))) {
        return Response.json({ error: 'already saved', code: 'secret_exists' }, { status: 409 });
      }
      stored = { names: applyList(stored.names, patch.variables), secrets: applyList(stored.secrets, patch.secrets) };
    }
    return Response.json(environmentOf());
  };
  if ((method === 'GET' && holdReads) || (method === 'PUT' && holdWrites)) {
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
  stored = { names: ['DEBUG'], secrets: ['API_TOKEN'] };
  ({ I18nProvider } = await import('@/lib/i18n'));
  ({ EnvironmentVariablesSettings } = await import('./EnvironmentVariablesSettings'));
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

const show = async () => act(async () => root.render(
  <I18nProvider>
    <EnvironmentVariablesSettings />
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

const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

const buttonNamed = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === text);

const click = async (element: HTMLElement) => act(async () => { element.click(); });

test('after the window reconnects to the same server over plain HTTP, an open Replace form closes and no value is sent', async () => {
  await show();
  await settle();
  await click(byLabel('Replace the value of API_TOKEN')!);
  await type(byLabel<HTMLInputElement>('New value for API_TOKEN')!, FAKE_VALUE);

  // Same server, new address: the phone left HTTPS for the LAN.
  secure = false;
  holdReads = true;
  await act(async () => runtime.switchRuntimeEndpoint({ apiBaseUrl: 'http://192.168.1.50:3000', runtimeKey: runtime.getRuntimeKey() }));
  await settle();
  const save = buttonNamed('Save');
  if (save) await click(save);
  await settle();
  expect(byLabel('New value for API_TOKEN')).toBeNull();

  holdReads = false;
  for (const { request, release } of held.splice(0)) if (request.method === 'GET') release(Response.json(environmentOf()));
  await settle();
  expect(host.textContent).toContain('This window reaches OpenChamber over plain HTTP');
  expect(byLabel('Replace the value of API_TOKEN')).toBeNull();
  expect(sent.some((request) => request.body.includes(FAKE_VALUE))).toBe(false);
});

test('shows neither value fields nor the plain-HTTP note until the server has answered', async () => {
  secure = false;
  holdReads = true;
  await show();
  await settle();
  expect(byLabel('Secret value')).toBeNull();
  expect(host.textContent).not.toContain('plain HTTP');

  for (const { release } of held.splice(0)) release(Response.json(environmentOf()));
  await settle();
  expect(byLabel('Secret value')).toBeNull();
  expect(host.textContent).toContain('This window reaches OpenChamber over plain HTTP');
});

const reconnect = async (apiBaseUrl: string) => {
  await act(async () => runtime.switchRuntimeEndpoint({ apiBaseUrl, runtimeKey: runtime.getRuntimeKey() }));
  await settle();
};

test('a save that answers after the window reconnected leaves the fields of the new connection', async () => {
  await show();
  await settle();
  holdWrites = true;
  await click(byLabel('Remove API_TOKEN')!);
  await settle();
  holdWrites = false;
  await reconnect('https://other.test');
  // The new connection's list does not wait for a request the old one may never answer.
  expect(byLabel('Secret value')).not.toBeNull();
  await act(async () => held.shift()!.release(Response.json(environmentOf())));
  await settle();
  expect(byLabel('Secret value')).not.toBeNull();
});

const LOAD_FAILED = 'Couldn\'t read the saved variables. Reopen Settings to try again.';

test('a refresh that fails after a save keeps the list and what is typed, and says the read failed', async () => {
  const { toast } = await import('@/components/ui');
  await show();
  await settle();
  holdWrites = true;
  await click(byLabel('Remove API_TOKEN')!);
  await settle();
  holdWrites = false;
  await reconnect('https://other.test');
  await type(byLabel<HTMLInputElement>('Variable name')!, 'TYPED_VARIABLE');

  // The save answers over the old connection, so the section reads again, and that read fails.
  failReads = true;
  const toastsBefore = toast.getToasts().length;
  await act(async () => held.shift()!.release(Response.json(environmentOf())));
  await settle();
  expect(byLabel<HTMLInputElement>('Variable name')!.value).toBe('TYPED_VARIABLE');
  expect(host.textContent).toContain('DEBUG');
  expect(host.textContent).not.toContain(LOAD_FAILED);
  expect(toast.getToasts().slice(toastsBefore).map((entry) => ('title' in entry ? entry.title : null))).toEqual([LOAD_FAILED]);
});

const submitOf = (field: HTMLElement) => field.closest('form')!.querySelector<HTMLButtonElement>('button[type="submit"]')!;

const addVariable = async (name: string) => {
  await type(byLabel<HTMLInputElement>('Variable name')!, name);
  await type(byLabel<HTMLInputElement>('Variable value')!, 'v');
  await click(submitOf(byLabel('Variable name')!));
  await settle();
};

const addSecret = async (name: string) => {
  await type(byLabel<HTMLInputElement>('Secret name')!, name);
  await type(byLabel<HTMLInputElement>('Secret value')!, FAKE_VALUE);
  await click(submitOf(byLabel('Secret name')!));
  await settle();
};

test('a secret added and a variable saved right after it both stay listed, whichever the server would handle first', async () => {
  await show();
  await settle();
  holdWrites = true;
  await addSecret('DEPLOY_TOKEN');
  await addVariable('LATE_VARIABLE');
  await answerNewestFirst();
  expect(stored).toEqual({ names: ['DEBUG', 'LATE_VARIABLE'], secrets: ['API_TOKEN', 'DEPLOY_TOKEN'] });
  expect(host.textContent).toContain('DEPLOY_TOKEN');
  expect(host.textContent).toContain('LATE_VARIABLE');
  expect(staysOnceShown('DEPLOY_TOKEN') && staysOnceShown('LATE_VARIABLE')).toBe(true);
});

test('Settings opened again while a save is pending lists what that save stored', async () => {
  await show();
  await settle();
  holdWrites = true;
  await addVariable('LATE_VARIABLE');
  await act(async () => root.render(<I18nProvider><div /></I18nProvider>));
  await show();
  await settle();
  await answerNewestFirst();
  expect(host.textContent).toContain('LATE_VARIABLE');
});

test('a removal made while another save is pending goes out when it is made, and a reconnect after it does not undo it', async () => {
  const { toast } = await import('@/components/ui');
  await show();
  await settle();
  holdWrites = true;
  await addVariable('FIRST_VARIABLE');
  await click(byLabel('Remove API_TOKEN')!);
  await settle();
  expect(sent.filter((request) => request.method === 'PUT')).toHaveLength(2);
  await reconnect('https://other.test');
  const toastsBefore = toast.getToasts().length;
  await answerNewestFirst();
  expect(stored.secrets).toEqual([]);
  expect(host.textContent).not.toContain('API_TOKEN');
  expect(toast.getToasts().slice(toastsBefore)).toEqual([]);
});

test('a save that never answers keeps neither a later save nor what it stored off the open section', async () => {
  await show();
  await settle();
  holdWrites = true;
  await addVariable('STUCK_VARIABLE');
  holdWrites = false;
  await addSecret('DEPLOY_TOKEN');
  expect(stored.secrets).toContain('DEPLOY_TOKEN');
  expect(byLabel<HTMLInputElement>('Secret name')!.disabled).toBe(false);
  expect(host.textContent).toContain('DEPLOY_TOKEN');

  await act(async () => root.render(<I18nProvider><div /></I18nProvider>));
  await show();
  await settle();
  expect(host.textContent).toContain('DEPLOY_TOKEN');
});

test('a secret added and one removed while an earlier save hangs show in the open list at once, and that save\'s late answer undoes neither', async () => {
  await show();
  await settle();
  holdWrites = true;
  await addVariable('LATE_VARIABLE');
  const late = held.shift()!;
  const answeredBeforeTheOthers = late.handle();
  holdWrites = false;
  await click(byLabel('Remove API_TOKEN')!);
  await settle();
  await addSecret('DEPLOY_TOKEN');
  expect(host.textContent).not.toContain('API_TOKEN');
  expect(host.textContent).toContain('DEPLOY_TOKEN');

  holdReads = true;
  await act(async () => late.release(answeredBeforeTheOthers));
  await settle();
  expect(host.textContent).not.toContain('API_TOKEN');
  expect(host.textContent).toContain('DEPLOY_TOKEN');
  holdReads = false;
  await answerNewestFirst();
  expect(host.textContent).not.toContain('API_TOKEN');
  expect(host.textContent).toContain('DEPLOY_TOKEN');
  expect(host.textContent).toContain('LATE_VARIABLE');
});

test('Settings opened again lists a save that finishes while another one from before still hangs', async () => {
  await show();
  await settle();
  holdWrites = true;
  await addVariable('STUCK_VARIABLE');
  await addSecret('DEPLOY_TOKEN');
  await act(async () => root.render(<I18nProvider><div /></I18nProvider>));
  await show();
  await settle();
  expect(host.textContent).not.toContain('DEPLOY_TOKEN');

  const finishing = held.pop()!;
  await act(async () => finishing.release(finishing.handle()));
  await settle();
  expect(host.textContent).toContain('DEPLOY_TOKEN');
});

test('adding a secret saved elsewhere since the list loaded changes nothing, says to replace it, and lists it', async () => {
  const { toast } = await import('@/components/ui');
  await show();
  await settle();
  stored.secrets = ['API_TOKEN', 'DEPLOY_TOKEN'];
  const toastsBefore = toast.getToasts().length;
  await addSecret('DEPLOY_TOKEN');
  expect(toast.getToasts().slice(toastsBefore).map((entry) => ('title' in entry ? entry.title : null))).toEqual(['DEPLOY_TOKEN is already saved. To change it, use "Replace value" next to its name.']);

  await click(byLabel('Replace the value of DEPLOY_TOKEN')!);
  await type(byLabel<HTMLInputElement>('New value for DEPLOY_TOKEN')!, FAKE_VALUE);
  await click(buttonNamed('Save')!);
  await settle();
  expect(byLabel('New value for DEPLOY_TOKEN')).toBeNull();
  expect(toast.getToasts()).toHaveLength(toastsBefore + 1);
});

test('the Settings save status stays at saving until the section\'s last save has answered', async () => {
  const { getSettingsSaveState } = await import('@/lib/persistence');
  await show();
  await settle();
  await settleBackgroundSettingsWrite();
  holdWrites = true;
  await addVariable('FIRST_VARIABLE');
  await addSecret('DEPLOY_TOKEN');
  const first = held.shift()!;
  await act(async () => first.release(first.handle()));
  await settle();
  expect(getSettingsSaveState()).toBe('saving');

  const second = held.shift()!;
  await act(async () => second.release(second.handle()));
  await settle();
  expect(getSettingsSaveState()).toBe('idle');
  expect(host.textContent).toContain('FIRST_VARIABLE');
  expect(host.textContent).toContain('DEPLOY_TOKEN');
});

test('a save the previous server never answers holds up neither the list nor the save status of Settings opened again on the new one', async () => {
  const { getSettingsSaveState } = await import('@/lib/persistence');
  await show();
  await settle();
  holdWrites = true;
  await addVariable('STUCK_VARIABLE');
  await reconnect('https://other.test');
  await settleBackgroundSettingsWrite();
  await addSecret('DEPLOY_TOKEN');
  await act(async () => root.render(<I18nProvider><div /></I18nProvider>));
  await show();
  await settle();

  const onNewServer = held.find((entry) => entry.request.origin === 'https://other.test')!;
  await act(async () => onNewServer.release(onNewServer.handle()));
  await settle();
  expect(host.textContent).toContain('DEPLOY_TOKEN');
  expect(getSettingsSaveState()).toBe('idle');
});

test('a variable save the browser aborts says the variable was not saved', async () => {
  const { toast } = await import('@/components/ui');
  await show();
  await settle();
  abortWrites = true;
  const toastsBefore = toast.getToasts().length;
  await addVariable('ABORTED_VARIABLE');
  expect(toast.getToasts().slice(toastsBefore).map((entry) => ('title' in entry ? entry.title : null))).toEqual(['Couldn\'t save the variable.']);
});

test('a save that answers after the section closed reads nothing, and still ends the save', async () => {
  const { getSettingsSaveState } = await import('@/lib/persistence');
  await show();
  await settle();
  await settleBackgroundSettingsWrite();
  holdWrites = true;
  await addVariable('LATE_VARIABLE');
  await act(async () => root.render(<I18nProvider><div /></I18nProvider>));
  const sentBefore = sent.length;

  await act(async () => held.shift()!.release(Response.json(environmentOf())));
  await settle();
  expect(sent.slice(sentBefore)).toEqual([]);
  expect(getSettingsSaveState()).toBe('idle');
});

test('a reconnect drops what was typed for Add and Replace, secrets and variables alike', async () => {
  await show();
  await settle();
  await type(byLabel<HTMLInputElement>('Variable name')!, 'TYPED_VARIABLE');
  await type(byLabel<HTMLInputElement>('Secret name')!, 'TYPED_SECRET');
  await type(byLabel<HTMLInputElement>('Secret value')!, FAKE_VALUE);
  await click(byLabel('Replace the value of API_TOKEN')!);
  await type(byLabel<HTMLInputElement>('New value for API_TOKEN')!, FAKE_VALUE);

  await act(async () => runtime.switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: runtime.getRuntimeKey() }));
  await settle();
  expect(byLabel<HTMLInputElement>('Variable name')!.value).toBe('');
  expect(byLabel<HTMLInputElement>('Secret name')!.value).toBe('');
  expect(byLabel<HTMLInputElement>('Secret value')!.value).toBe('');
  expect(byLabel('New value for API_TOKEN')).toBeNull();
});

test('a server that does not say whether it can save secrets gets its own note, not the plain-HTTP one', async () => {
  oldServer = true;
  await show();
  await settle();
  expect(host.textContent).toContain('older OpenChamber');
  expect(host.textContent).not.toContain('plain HTTP');
  expect(byLabel('Secret value')).toBeNull();
  expect(byLabel('Remove API_TOKEN')).not.toBeNull();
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
          stored.secrets = [...stored.secrets, 'DEPLOY_TOKEN'];
          throw new Error('the relay dropped');
        } },
        close: () => undefined,
      };
    },
  }));
  try {
    secure = false;
    await show();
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
    await show();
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
