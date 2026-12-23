import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
let clipboardReads = 0;
Object.defineProperties(browser.navigator, {
  platform: { configurable: true, value: 'Linux x86_64' },
  clipboard: {
    configurable: true,
    value: { readText: async () => { clipboardReads += 1; throw new Error('clipboard read denied'); } },
  },
});
Object.defineProperty(browser.HTMLCanvasElement.prototype, 'getContext', {
  configurable: true,
  value: () => ({
    fillRect() {},
    measureText: () => ({ width: 8, actualBoundingBoxAscent: 12, actualBoundingBoxDescent: 3 }),
  }),
});
Object.defineProperty(browser.document, 'fonts', {
  configurable: true,
  value: { load: async () => [], add() {}, addEventListener() {}, removeEventListener() {} },
});
// Stores ask the server for its home and location, which nothing answers; the emulator's WASM is a local file.
const originalFetch = globalThis.fetch;
const fetchLocalFiles = Object.assign(
  (input: string | URL | Request, init?: RequestInit) => (String(input).startsWith('file:') ? originalFetch(input, init) : new Promise<Response>(() => {})),
  originalFetch,
);
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, Event: browser.Event,
  CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent,
  ClipboardEvent: browser.ClipboardEvent, DataTransfer: browser.DataTransfer,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  fetch: fetchLocalFiles,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { createTestRuntimeAPIs, testThemeContext } = await import('@/contexts/testing/appContexts');
const { useTerminalStore } = await import('@/stores/useTerminalStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { SyncProvider } = await import('@/sync/sync-context');
const { OpenCode } = await import('@opencode/client');
const { TerminalView } = await import('./TerminalView');

const sdk = OpenCode.make({ baseUrl: 'http://terminal.test', fetch: () => new Promise<Response>(() => {}) });
const sent: string[] = [];
const apis = createTestRuntimeAPIs({
  terminal: {
    createSession: async () => ({ sessionId: 'pty', cols: 80, rows: 24, status: 'running' }),
    connect: () => ({ close: () => {} }),
    sendInput: async (_sessionId, data) => { sent.push(data); },
    resize: async () => {}, close: async () => {},
  },
});

const nextFrame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
let host: HTMLDivElement;
let root: Root;
let input: HTMLTextAreaElement;

beforeEach(async () => {
  sent.length = 0;
  clipboardReads = 0;
  useUIStore.setState({ showTerminalQuickKeysOnDesktop: true });
  useSessionUIStore.setState({ currentSessionId: 'ses_1' });
  useTerminalStore.getState().clearAll();
  useTerminalStore.getState().ensureDirectory('/repo');
  const [tab] = useTerminalStore.getState().getDirectoryState('/repo')!.tabs;
  useTerminalStore.getState().setTabSessionId('/repo', tab!.id, 'pty');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <SyncProvider sdk={sdk} directory="/repo"><I18nProvider>
        <RuntimeAPIContext.Provider value={apis}><ThemeSystemContext.Provider value={testThemeContext}>
          <TerminalView visible directory="/repo" />
        </ThemeSystemContext.Provider></RuntimeAPIContext.Provider>
      </I18nProvider></SyncProvider>,
    );
  });
  // The terminal takes focus once the emulator has loaded and handles keys.
  while (document.activeElement !== host.querySelector('textarea')) await act(nextFrame);
  input = host.querySelector('textarea')!;
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  useTerminalStore.getState().clearAll();
});

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const ctrlButton = () => Array.from(host.querySelectorAll('button'))
  .find((button) => button.textContent?.includes('Control modifier'))!;
const holdCtrl = async () => {
  await act(async () => ctrlButton().click());
  expect(ctrlButton().getAttribute('aria-pressed')).toBe('true');
};
const press = async (target: EventTarget, init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  await act(async () => { target.dispatchEvent(event); });
  return event;
};

test('sticky Ctrl leaves Ctrl+Shift+V to the native paste when clipboard reads are denied', async () => {
  await holdCtrl();
  const keydown = await press(input, { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true });
  expect(clipboardReads).toBe(1);
  expect(keydown.defaultPrevented).toBe(false);
  expect(sent).toEqual([]);

  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', 'pasted text');
  await act(async () => { input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })); });
  expect(sent).toEqual(['pasted text']);
  expect(ctrlButton().getAttribute('aria-pressed')).toBe('false');
});

test('sticky Ctrl turns a plain C into 0x03 with focus in the terminal or outside it', async () => {
  for (const target of [input, document.body]) {
    sent.length = 0;
    await holdCtrl();
    const keydown = await press(target, { key: 'c', code: 'KeyC' });
    expect(keydown.defaultPrevented).toBe(true);
    expect(sent).toEqual(['\u0003']);
  }
});
