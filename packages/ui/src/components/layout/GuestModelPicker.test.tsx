import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

let GuestModelPicker: typeof import('./GuestModelPicker')['GuestModelPicker'];
let requestGuestModelPick: typeof import('@/lib/guests/model-pick')['requestGuestModelPick'];
let useGuestModelPickStore: typeof import('@/lib/guests/model-pick')['useGuestModelPickStore'];
let useConfigStore: typeof import('@/stores/useConfigStore')['useConfigStore'];
let I18nProvider: typeof import('@/lib/i18n')['I18nProvider'];
let dom: Window;
let root: Root;
let host: HTMLDivElement;
let restoreFetch: () => void;
const globals = new Map<string, PropertyDescriptor | undefined>();

const catalogModel = (providerID: string, modelID: string, name: string) => ({
  id: modelID, modelID, providerID, name, capabilities: { tools: true, input: ['text'], output: ['text'] }, variants: [], time: { released: 0 },
  cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }], status: 'active' as const, enabled: true, limit: { context: 0, output: 0 },
});

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost', width: 1280, height: 800 });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement, HTMLButtonElement: dom.HTMLButtonElement,
    HTMLIFrameElement: dom.HTMLIFrameElement, DocumentFragment: dom.DocumentFragment, DOMRect: dom.DOMRect,
    SVGElement: dom.SVGElement, Document: dom.Document, ShadowRoot: dom.ShadowRoot,
    Event: dom.Event, MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent,
    KeyboardEvent: dom.KeyboardEvent, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(values)) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  for (const [name, size] of [['clientHeight', 400], ['clientWidth', 380]] as const) {
    Object.defineProperty(dom.HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains('overlay-scrollbar-target') ? size : 0; },
    });
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(() => undefined));
  restoreFetch = () => fetch.mockRestore();
  ({ GuestModelPicker } = await import('./GuestModelPicker'));
  ({ requestGuestModelPick, useGuestModelPickStore } = await import('@/lib/guests/model-pick'));
  ({ useConfigStore } = await import('@/stores/useConfigStore'));
  ({ I18nProvider } = await import('@/lib/i18n'));
  useConfigStore.setState({
    providers: [
      { id: 'anthropic', name: 'Anthropic', activation: 'enabled' as const, package: 'anthropic', models: [catalogModel('anthropic', 'claude', 'Claude')] },
      { id: 'openai', name: 'OpenAI', activation: 'enabled' as const, package: 'openai', models: [catalogModel('openai', 'gpt', 'GPT')] },
    ],
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => useGuestModelPickStore.getState().request?.settle(null));
  await act(async () => root.unmount());
  host.remove();
  restoreFetch();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
  await dom.happyDOM.abort();
  dom.close();
});

const open = async () => {
  const pick = requestGuestModelPick({ guestId: 'workflow', supported: () => true, clicked: () => true, holds: new Map() }, null, { providerID: 'openai', modelID: 'gpt' });
  await act(async () => root.render(<I18nProvider><GuestModelPicker /></I18nProvider>));
  return { pick };
};
const row = (name: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
  .find((option) => option.textContent?.includes(name));

test('lists the app models, marks the current one and hands back the model the user clicks', async () => {
  const { pick } = await open();
  expect(document.body.textContent).toContain('workflow');
  expect(row('GPT')?.getAttribute('aria-selected')).toBe('true');
  await act(async () => row('Claude')?.click());
  expect(await pick).toEqual({ providerID: 'anthropic', modelID: 'claude' });
  expect(document.querySelector('[role="option"]')).toBeNull();
});

test('Escape in the search field closes the picker as cancelled', async () => {
  const { pick } = await open();
  const search = document.querySelector<HTMLInputElement>('input');
  await act(async () => search?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(await pick).toBeNull();
  expect(document.querySelector('[role="option"]')).toBeNull();
});

test('says the models are loading while the catalog of the frame folder has not arrived, unavailable once that load failed, and lists nothing', async () => {
  const pick = requestGuestModelPick({ guestId: 'workflow', supported: () => true, clicked: () => true, holds: new Map() }, '/another/project', null);
  await act(async () => root.render(<I18nProvider><GuestModelPicker /></I18nProvider>));
  expect(document.querySelector('[data-guest-model-picker-state]')?.getAttribute('data-guest-model-picker-state')).toBe('loading');
  expect(document.querySelector('[role="option"]')).toBeNull();
  await act(async () => useGuestModelPickStore.setState({ loadFailed: true }));
  expect(document.querySelector('[data-guest-model-picker-state]')?.getAttribute('data-guest-model-picker-state')).toBe('unavailable');
  await act(async () => useGuestModelPickStore.getState().request?.settle(null));
  expect(await pick).toBeNull();
});
