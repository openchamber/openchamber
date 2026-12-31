import { afterEach, describe, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import type { FileContentSearchMatch, FileContentSearchOutcome, FileContentSearchQuery } from '@/lib/api/types';

const browser = new Window({ url: 'http://localhost/', width: 1280, height: 800 });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement, Event: browser.Event,
  KeyboardEvent: browser.KeyboardEvent,
  getComputedStyle: browser.getComputedStyle.bind(browser), matchMedia: browser.matchMedia.bind(browser),
  ResizeObserver: browser.ResizeObserver, MutationObserver: browser.MutationObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});

// The palette is about its own list: the session, the directory and the open action it
// would read are set here, and stores imported along the way ask the server for the home and
// location, which nothing answers.
const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async () => new Promise<Response>(() => {}), originalFetch);

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../browser/src/api/index');
const { useContextWindowStore } = await import('@/lib/contextWindow/store');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { SyncProvider } = await import('@/sync/sync-context');
const { OpenCode } = await import('@opencode/client');
const { useUIStore } = await import('@/stores/useUIStore');
const { FileContentSearchPalette } = await import('./FileContentSearchPalette');
// Bootstrap stays pending: the palette reads only the stores this test sets.
const sdk = OpenCode.make({ baseUrl: 'http://palette.test', fetch: () => new Promise<Response>(() => undefined) });

type Deferred = {
  payload: FileContentSearchQuery;
  resolve: (outcome: FileContentSearchOutcome) => void;
  reject: (error: Error) => void;
};

let requests: Deferred[] = [];
const searchContents = (payload: FileContentSearchQuery) => new Promise<FileContentSearchOutcome>((resolve, reject) => {
  requests.push({ payload, resolve, reject });
});

const match = (name: string, root = '/repo'): FileContentSearchMatch => ({
  path: `${root}/${name}`, relativePath: name, line: 3, column: 1, text: 'needle', ranges: [[0, 6]], cutStart: false,
});

let reactRoot: Root | null = null;
let container: HTMLElement | null = null;

const flush = async () => {
  for (let index = 0; index < 4; index += 1) await act(async () => {});
};

const advance = (milliseconds: number) => act(async () => {
  jest.advanceTimersByTime(milliseconds);
});

let reads: Array<{ path: string; resolve: () => void }> = [];
const readFile = (path: string) => new Promise<{ content: string; path: string }>((resolve) => {
  reads.push({ path, resolve: () => resolve({ content: 'needle\n', path }) });
});

const render = async () => {
  useSessionUIStore.setState({ currentSessionId: 'ses_test' });
  useContextWindowStore.setState({ followedDirectory: '/repo' });
  useUIStore.setState({ isFileContentSearchOpen: true });
  container = document.createElement('div');
  document.body.append(container);
  reactRoot = createRoot(container);
  const web = createWebAPIs();
  await act(async () => reactRoot?.render(
    <SyncProvider sdk={sdk} directory="/repo">
      <I18nProvider>
        <RuntimeAPIContext.Provider value={{ ...web, files: { ...web.files, searchContents, statFile: undefined, readFile } }}>
          <FileContentSearchPalette />
        </RuntimeAPIContext.Provider>
      </I18nProvider>
    </SyncProvider>,
  ));
  await flush();
};

const type = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>('[data-slot="command-input"]');
  if (!input) throw new Error('The palette has no input');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const items = () => [...document.querySelectorAll('[data-slot="command-item"]')].map((item) => item.textContent ?? '');
const leadingIsSpinner = () => document.querySelector('[data-slot="command-input-wrapper"]')?.firstElementChild?.getAttribute('role') === 'status';
const clickItem = async (text: string) => {
  const item = [...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]')].find((node) => node.textContent?.includes(text));
  if (!item) throw new Error(`No row for ${text}`);
  await act(async () => { item.click(); });
};
const listText = () => document.querySelector('[data-slot="command-list"]')?.textContent ?? '';

afterEach(async () => {
  await act(async () => reactRoot?.unmount());
  reactRoot = null;
  container?.remove();
  container = null;
  requests = [];
  reads = [];
  document.body.innerHTML = '';
  jest.useRealTimers();
  globalThis.fetch = originalFetch;
});

describe('FileContentSearchPalette', () => {
  test('keeps the previous hits while the next query runs and drops them after a close', async () => {
    jest.useFakeTimers();
    await render();

    await type('needle');
    await advance(260);
    expect(requests).toHaveLength(1);
    expect(leadingIsSpinner()).toBe(true);
    expect(items()).toHaveLength(0);

    requests[0].resolve({ status: 'ok', matches: [match('a.ts'), match('b.ts')], stopped: null });
    await flush();
    expect(leadingIsSpinner()).toBe(false);
    expect(items()).toHaveLength(2);

    // The next keystroke starts a new query; the hits on screen must not be taken away.
    await type('needle2');
    expect(leadingIsSpinner()).toBe(true);
    expect(items()).toHaveLength(2);
    expect(listText()).not.toContain('Searching');

    await advance(260);
    expect(requests).toHaveLength(2);
    expect(items()).toHaveLength(2);

    requests[1].resolve({ status: 'ok', matches: [], stopped: null });
    await flush();
    expect(items()).toHaveLength(0);
    expect(listText()).toContain('No matches.');

    // Closing and reopening starts from an empty palette, not from the last answer.
    const dialog = document.querySelector('[data-slot="dialog-content"]');
    if (!dialog) throw new Error('The palette is not on screen');
    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(useUIStore.getState().isFileContentSearchOpen).toBe(false);
    expect(document.querySelector<HTMLInputElement>('[data-slot="command-input"]')?.value ?? '').toBe('');

    await act(async () => useUIStore.getState().setFileContentSearchOpen(true));
    await flush();
    await type('needle3');
    expect(items()).toHaveLength(0);
    await advance(260);
    expect(requests).toHaveLength(3);
  });

  test('drops hits from the previous directory at once and never opens them in the next one', async () => {
    jest.useFakeTimers();
    const opened: Array<{ directory: string; path: string }> = [];
    useUIStore.setState({
      openContextFileAtLine: (directory: string, path: string) => { opened.push({ directory, path }); },
    });
    await render();

    await type('needle');
    await advance(260);
    requests[0].resolve({ status: 'ok', matches: [match('a.ts')], stopped: null });
    await flush();
    expect(items()).toHaveLength(1);

    // An open of a hit from /repo is still checking the file when the session moves to /other.
    await clickItem('a.ts');
    expect(reads).toHaveLength(1);

    await act(async () => useContextWindowStore.setState({ followedDirectory: '/other' }));
    // The rows from /repo are gone in the same render that switched the directory.
    expect(items()).toHaveLength(0);
    expect(leadingIsSpinner()).toBe(true);

    reads[0].resolve();
    await flush();
    expect(opened).toEqual([]);
    expect(useUIStore.getState().isFileContentSearchOpen).toBe(true);

    await advance(260);
    const pending = requests.at(-1);
    expect(pending?.payload.directory).toBe('/other');
    expect(items()).toHaveLength(0);

    pending?.resolve({ status: 'ok', matches: [match('b.ts', '/other')], stopped: null });
    await flush();
    expect(items()).toHaveLength(1);

    await clickItem('b.ts');
    reads.at(-1)?.resolve();
    await flush();
    expect(opened).toEqual([{ directory: '/other', path: '/other/b.ts' }]);
    expect(useUIStore.getState().isFileContentSearchOpen).toBe(false);
  });
});
