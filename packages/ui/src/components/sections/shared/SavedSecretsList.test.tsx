import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { SideRelay } from '@/lib/relay/side-relay';

const FAKE_VALUE = 'fake-secret-value-for-tests';

let SavedSecretsList: typeof import('./SavedSecretsList')['SavedSecretsList'];
let I18nProvider: typeof import('@/lib/i18n')['I18nProvider'];
let dom: Window;
let root: Root;
let host: HTMLDivElement;
const globals = new Map<string, PropertyDescriptor | undefined>();

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost' });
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
    // The stores these components import ask the server for state; none of it matters here.
    fetch: async () => Response.json([]),
  };
  for (const [name, value] of Object.entries(values)) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  ({ I18nProvider } = await import('@/lib/i18n'));
  ({ SavedSecretsList } = await import('./SavedSecretsList'));
  const { createRoot } = await import('react-dom/client');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await dom.happyDOM.close();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
});

type Calls = { set: [string, string, 'add' | 'replace'][]; removed: string[] };

const render = async (names: string[], canSave: boolean, secretRoute: (() => boolean) | null = () => true, sideRelay: SideRelay | null = null): Promise<Calls> => {
  const calls: Calls = { set: [], removed: [] };
  await act(async () => root.render(
    <I18nProvider>
      <SavedSecretsList
        names={names}
        disabled={false}
        canSave={canSave}
        secretRoute={secretRoute}
        sideRelay={sideRelay}
        onSet={async (name, value, entry) => { calls.set.push([name, value, entry]); return true; }}
        onRemove={async (name) => { calls.removed.push(name); return true; }}
      />
    </I18nProvider>,
  ));
  return calls;
};

const byLabel = <T extends Element = HTMLElement>(label: string) => host.querySelector<T & Element>(`[aria-label="${label}"]`);

const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

const buttonNamed = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === text)!;

const click = async (element: HTMLElement) => act(async () => { element.click(); });

test('replaces a saved secret through a masked field and needs a value to save', async () => {
  const calls = await render(['API_TOKEN'], true);
  await click(byLabel('Replace the value of API_TOKEN')!);
  const field = byLabel<HTMLInputElement>('New value for API_TOKEN')!;
  expect(field.type).toBe('password');
  expect(field.getAttribute('autocomplete')).toBe('one-time-code');
  await type(field, '   ');
  expect(buttonNamed('Save').disabled).toBe(true);

  await type(field, FAKE_VALUE);
  await click(buttonNamed('Save'));

  expect(calls.set).toEqual([['API_TOKEN', FAKE_VALUE, 'replace']]);
  expect(byLabel('New value for API_TOKEN')).toBeNull();
  expect(host.innerHTML).not.toContain(FAKE_VALUE);
});

test('adds a secret by name and a masked value', async () => {
  const calls = await render([], true);
  expect(host.textContent).toContain('No saved secrets yet.');
  const name = byLabel<HTMLInputElement>('Secret name')!;
  const value = byLabel<HTMLInputElement>('Secret value')!;
  expect(value.type).toBe('password');
  expect(value.getAttribute('autocomplete')).toBe('one-time-code');

  await type(name, 'DEPLOY_TOKEN');
  expect(buttonNamed('Add').disabled).toBe(true);
  await type(value, FAKE_VALUE);
  await click(buttonNamed('Add'));

  expect(calls.set).toEqual([['DEPLOY_TOKEN', FAKE_VALUE, 'add']]);
  expect(name.value).toBe('');
  expect(value.value).toBe('');
});

test('over a connection that isn\'t secure, shows the note in place of every value field and still removes', async () => {
  const calls = await render(['API_TOKEN'], false);
  expect(host.textContent).toContain('This window reaches OpenChamber over plain HTTP');
  expect(host.querySelectorAll('input')).toHaveLength(0);
  expect(byLabel('Replace the value of API_TOKEN')).toBeNull();

  await click(byLabel('Remove API_TOKEN')!);
  expect(calls.removed).toEqual(['API_TOKEN']);
  expect(calls.set).toEqual([]);
});

test('shows neither value fields nor the note while the server has not answered, and keeps Remove', async () => {
  const calls = await render(['API_TOKEN'], false, null);
  expect(host.querySelectorAll('input')).toHaveLength(0);
  expect(host.textContent).not.toContain('plain HTTP');
  expect(byLabel('Replace the value of API_TOKEN')).toBeNull();
  await click(byLabel('Remove API_TOKEN')!);
  expect(calls.removed).toEqual(['API_TOKEN']);
});

test('refuses a name or a value the agent\'s secret card would refuse, and says why', async () => {
  const calls = await render([], true);
  const name = byLabel<HTMLInputElement>('Secret name')!;
  const value = byLabel<HTMLInputElement>('Secret value')!;
  await type(value, FAKE_VALUE);

  await type(name, `A${'B'.repeat(64)}`);
  expect(host.textContent).toContain('Use at most 64 characters.');
  expect(buttonNamed('Add').disabled).toBe(true);

  await type(name, '__proto__');
  expect(host.textContent).toContain('This name is reserved.');
  expect(buttonNamed('Add').disabled).toBe(true);

  await type(name, 'DEPLOY_TOKEN');
  await type(value, 'v'.repeat(16_001));
  expect(host.textContent).toContain('A value can be at most 16,000 characters.');
  expect(buttonNamed('Add').disabled).toBe(true);
  expect(calls.set).toEqual([]);
});

test('closes an open Replace form once the connection the server allowed it on is gone', async () => {
  let sameConnection = true;
  await render(['API_TOKEN'], true, () => sameConnection);
  await click(byLabel('Replace the value of API_TOKEN')!);
  await type(byLabel<HTMLInputElement>('New value for API_TOKEN')!, FAKE_VALUE);

  sameConnection = false;
  const runtime = await import('@/lib/runtime-switch');
  const original = { apiBaseUrl: runtime.getRuntimeApiBaseUrl(), runtimeKey: runtime.getRuntimeKey() };
  try {
    await act(async () => runtime.switchRuntimeEndpoint({ apiBaseUrl: 'http://192.168.1.50:3000', runtimeKey: original.runtimeKey }));
    expect(byLabel('New value for API_TOKEN')).toBeNull();
    expect(host.querySelectorAll('input')).toHaveLength(0);
  } finally {
    runtime.switchRuntimeEndpoint(original);
  }
});

test('offers no Replace for a name saved before the card\'s rules, and still removes it', async () => {
  const legacy = `A${'B'.repeat(64)}`;
  const calls = await render([legacy, 'API_TOKEN'], true);
  expect(byLabel(`Replace the value of ${legacy}`)).toBeNull();
  expect(byLabel('Replace the value of API_TOKEN')).not.toBeNull();

  await click(byLabel(`Remove ${legacy}`)!);
  expect(calls.removed).toEqual([legacy]);
});

test('over plain HTTP the value fields stay when the phone has a relay to save over, and without one the note names another window', async () => {
  await render(['API_TOKEN'], false, () => true, { kind: 'relay', send: async () => Response.json({}) });
  expect(byLabel('Secret value')).not.toBeNull();
  expect(host.textContent).not.toContain('plain HTTP');

  await render(['API_TOKEN'], false, () => true, { kind: 'none' });
  expect(byLabel('Secret value')).toBeNull();
  expect(host.textContent).toContain('has no relay');
  expect(byLabel('Remove API_TOKEN')).not.toBeNull();
});
