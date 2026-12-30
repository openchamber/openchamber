import { afterAll, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { RuntimeAPIs } from '@/lib/api/types';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  HTMLElement: browser.HTMLElement, HTMLAnchorElement: browser.HTMLAnchorElement,
  Element: browser.Element, Node: browser.Node, Text: browser.Text,
  SVGElement: browser.SVGElement, customElements: browser.customElements,
  MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser,
  XMLSerializer: browser.XMLSerializer, IntersectionObserver: browser.IntersectionObserver,
  ResizeObserver: browser.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
});
const realFetch = globalThis.fetch;
// Files under /short, and the paths its cached name listing still answers with.
const shortFiles = new Set<string>();
let cachedNames: string[] = [];
let renderLookups = 0;
const answerShort = (url: URL): Response => {
  if (url.pathname === '/api/fs/stat') return Response.json({ exists: shortFiles.has(url.searchParams.get('path') ?? '') });
  const suffix = `/${url.searchParams.get('name')}`;
  const live = url.searchParams.get('live') === 'true';
  if (!live) renderLookups += 1;
  const listed = live ? [...shortFiles] : cachedNames;
  return Response.json({ paths: listed.filter((path) => path.endsWith(suffix)) });
};
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url.includes('/api/fs/') && new Headers(init?.headers).get('x-opencode-directory') === '/short') return answerShort(new URL(url, 'http://localhost'));
  if (url.includes('/api/fs/stat') && url.includes('outside')) return Response.json({ error: 'Access to file denied' }, { status: 403 });
  if (url.includes('/api/fs/stat')) return Response.json({ exists: !/gone\.md|unlisted\.md/.test(url) });
  if (url.includes('/api/fs/find-by-name') && url.includes('unlisted')) return Response.json({ error: 'Could not list the workspace files' }, { status: 500 });
  if (url.includes('/api/fs/find-by-name')) return Response.json({ paths: [] });
  if (url.includes('/api/location')) return Response.json({ directory: '/repo', project: { directory: '/repo' } });
  return Response.json([]);
};

const { MarkdownContent } = await import('../MarkdownRendererImpl');
const { I18nProvider } = await import('@/lib/i18n');
const { useUIStore } = await import('@/stores/useUIStore');
const { registerRuntimeAPIs } = await import('@/contexts/runtimeAPIRegistry');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const unavailable = (name: string): never => {
  throw new Error(`Unexpected runtime capability: ${name}`);
};
const runtimeApis = (overrides: Pick<RuntimeAPIs, 'runtime' | 'files'> & Partial<RuntimeAPIs>): RuntimeAPIs => ({
  get terminal(): never { return unavailable('terminal'); },
  get git(): never { return unavailable('git'); },
  get settings(): never { return unavailable('settings'); },
  get notifications(): never { return unavailable('notifications'); },
  get sourceControl(): never { return unavailable('sourceControl'); },
  ...overrides,
});
const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
afterAll(async () => {
  await act(() => root.unmount());
  browser.happyDOM.abort();
  globalThis.fetch = realFetch;
});

test('local href clicks prevent browser navigation and open decoded files through MarkdownLink', async () => {
  for (const [href, path] of [
    ['docs/%E4%B8%AD%E6%96%87.md', '/repo/docs/中文.md'],
    ['docs/a%20%20b.md', '/repo/docs/a  b.md'],
    ['report.md', '/repo/report.md'],
    ['%20%20report.md', '/repo/  report.md'],
    ['report.md%20%20', '/repo/report.md  '],
    ['docs/a%3Cb.md', '/repo/docs/a<b.md'],
    ['docs/a%3Eb.md', '/repo/docs/a>b.md'],
    ['docs/a%3A%2F%2Fb.md', '/repo/docs/a:/b.md'],
    ['docs/50%2525off.md', '/repo/docs/50%25off.md'],
  ]) {
    await act(() => root.render(<I18nProvider>
      <MarkdownContent content={`[Open file](${href})`} directory="/repo" mode="static" />
    </I18nProvider>));
    const link = host.querySelector('a');
    if (!link) throw new Error(`Missing rendered link for ${href}`);
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    await act(() => { link.dispatchEvent(click); });
    expect(click.defaultPrevented).toBe(true);
    expect(useUIStore.getState().pendingFileFocusPath).toBe(path);
    const panel = useUIStore.getState().contextPanelByDirectory['/repo'];
    expect(panel.tabs.find((tab) => tab.id === panel.activeTabId)?.targetPath).toBe(path);
  }
});

test('a file link that was not confirmed is checked at the click and opens no empty tab', async () => {
  const { toast } = await import('@/components/ui');
  let settle: () => void = () => undefined;
  const settled = new Promise<void>((resolve) => { settle = resolve; });
  const toastError = spyOn(toast, 'error').mockImplementation(() => {
    settle();
    return 'test-toast';
  });
  const unsubscribe = useUIStore.subscribe((state) => {
    if (state.pendingFileFocusPath === '/repo/gone.md') settle();
  });
  try {
    await act(() => root.render(<I18nProvider>
      <MarkdownContent content="[Notes](gone.md)" directory="/repo" mode="static" />
    </I18nProvider>));
    const link = host.querySelector('a');
    if (!link) throw new Error('Missing rendered link');
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      link.dispatchEvent(click);
      await settled;
    });
    expect(click.defaultPrevented).toBe(true);
    expect(toastError.mock.calls.map(([message]) => message)).toEqual(['gone.md was not found']);
    expect(useUIStore.getState().contextPanelByDirectory['/repo']?.tabs.map((tab) => tab.targetPath)).not.toContain('/repo/gone.md');
  } finally {
    unsubscribe();
    toastError.mockRestore();
  }
});

test('a short link opens only a file that exists at the click, whatever the render found', async () => {
  const { toast } = await import('@/components/ui');
  let settle: (outcome: string) => void = () => undefined;
  const toastError = spyOn(toast, 'error').mockImplementation((message) => {
    settle(`toast: ${String(message)}`);
    return 'test-toast';
  });
  const unsubscribe = useUIStore.subscribe((state) => {
    if (state.pendingFileFocusPath?.startsWith('/short/')) settle(`open: ${state.pendingFileFocusPath}`);
  });
  const confirmed = () => host.querySelector('a, [data-streamdown="inline-code"]')?.getAttribute('data-openchamber-file-path') ?? null;
  const render = async (content: string, listed: string[], existing: string[], expected: string | null) => {
    cachedNames = listed;
    renderLookups = 0;
    shortFiles.clear();
    existing.forEach((path) => shortFiles.add(path));
    await act(() => root.render(null));
    await act(() => root.render(<I18nProvider>
      <MarkdownContent content={content} directory="/short" enableFileReferences settled />
    </I18nProvider>));
    for (let turn = 0; turn < 50 && (renderLookups === 0 || confirmed() !== expected); turn += 1) {
      await act(async () => undefined);
    }
    expect(renderLookups).toBe(1);
    expect(confirmed()).toBe(expected);
  };
  const click = async () => {
    const target = host.querySelector('a, [data-streamdown="inline-code"]');
    if (!target) throw new Error('Missing rendered file reference');
    useUIStore.setState({ pendingFileFocusPath: null });
    const outcome = new Promise<string>((resolve) => { settle = resolve; });
    let result = '';
    await act(async () => {
      target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
      result = await outcome;
    });
    return result;
  };
  try {
    await render('[Later](later.md)', [], [], null);
    shortFiles.add('/short/docs/later.md');
    expect(await click()).toBe('open: /short/docs/later.md');

    await render('[Kept](kept.md)', ['/short/docs/kept.md'], ['/short/docs/kept.md'], '/short/docs/kept.md');
    expect(await click()).toBe('open: /short/docs/kept.md');

    await render('[Dropped](dropped.md)', ['/short/docs/dropped.md'], [], '/short/docs/dropped.md');
    expect(await click()).toBe('toast: dropped.md was not found');

    await render('[Pair](pair.md)', ['/short/a/pair.md', '/short/b/pair.md'], ['/short/b/pair.md'], null);
    expect(await click()).toBe('open: /short/b/pair.md');

    await render('Open `moved.md` first.', ['/short/a/moved.md'], ['/short/b/moved.md'], '/short/a/moved.md');
    expect(await click()).toBe('open: /short/b/moved.md');
  } finally {
    unsubscribe();
    toastError.mockRestore();
    await act(() => root.render(null));
  }
});

test('fragment clicks scroll to decoded or literal IDs without browser navigation', async () => {
  await act(() => root.render(<I18nProvider>
    <MarkdownContent content="[Malformed](#%zz) [Encoded](#review%2Dnotes)" mode="static" />
  </I18nProvider>));
  const markdown = host.querySelector('[data-markdown-content]');
  if (!markdown) throw new Error('Missing rendered Markdown');

  for (const [href, id] of [['#%zz', '%zz'], ['#review%2Dnotes', 'review-notes']]) {
    const link = markdown.querySelector(`a[href="${href}"]`);
    if (!link) throw new Error(`Missing rendered link for ${href}`);
    const heading = document.createElement('h2');
    heading.id = id;
    let scrolled = false;
    heading.scrollIntoView = () => { scrolled = true; };
    markdown.append(heading);
    try {
      const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
      await act(() => { link.dispatchEvent(click); });
      expect(click.defaultPrevented).toBe(true);
      expect(scrolled).toBe(true);
    } finally {
      heading.remove();
    }
  }
});

test('an address written without a protocol reads left to right inside right-to-left text', async () => {
  await act(() => root.render(<I18nProvider>
    <MarkdownContent content={'افتح 127.0.0.1:3000/x أو [الوثائق](https://example.com/docs) الآن'} mode="static" />
  </I18nProvider>));
  expect(host.querySelector('a[href="http://127.0.0.1:3000/x"]')?.getAttribute('dir')).toBe('ltr');
  expect(host.querySelector('a[href="https://example.com/docs"]')?.getAttribute('dir')).not.toBe('ltr');
});

test('an extension path link asks for confirmation instead of installing on one click', async () => {
  const { useGuestInstallRequestStore } = await import('@/lib/guests/install-request');
  useGuestInstallRequestStore.setState({ request: null });
  try {
    await act(() => root.render(<I18nProvider>
      <MarkdownContent content="[Install extension](openchamber://extensions/install?path=/Users/me/ext)" mode="static" />
    </I18nProvider>));
    const button = host.querySelector('button');
    if (!button) throw new Error('Missing rendered install button');
    await act(() => button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
    expect(useGuestInstallRequestStore.getState().request).toMatchObject({
      source: '/Users/me/ext', confirmed: false,
    });
  } finally {
    useGuestInstallRequestStore.setState({ request: null });
    await act(() => root.render(null));
  }
});

test('desktop mail links open through the local bridge and never fall back to the browser', async () => {
  const opened: string[] = [];
  const browserOpened: string[] = [];
  const previousElectron = Object.getOwnPropertyDescriptor(window, '__OPENCHAMBER_ELECTRON__');
  const previousDesktop = Object.getOwnPropertyDescriptor(window, '__OPENCHAMBER_DESKTOP__');
  const previousOpen = window.open;
  window.open = (url?: string | URL) => {
    browserOpened.push(String(url ?? ''));
    return null;
  };
  const clickMail = async () => {
    await act(() => root.render(<I18nProvider>
      <MarkdownContent content="[Email support](mailto:support@example.test?subject=Help)" directory="/repo" mode="static" />
    </I18nProvider>));
    const link = host.querySelector('a[href="mailto:support@example.test?subject=Help"]');
    if (!link) throw new Error('Missing rendered mailto link');
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    await act(() => { link.dispatchEvent(click); });
    return click.defaultPrevented;
  };
  try {
    Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
    Object.defineProperty(window, '__OPENCHAMBER_DESKTOP__', {
      configurable: true,
      value: { openExternal: async (url: string) => { opened.push(url); } },
    });
    expect(await clickMail()).toBe(true);
    expect(opened).toEqual(['mailto:support@example.test?subject=Help']);

    // A remote page in the desktop shell has no openExternal bridge.
    Object.defineProperty(window, '__OPENCHAMBER_DESKTOP__', { configurable: true, value: {} });
    expect(await clickMail()).toBe(true);
    expect(opened).toEqual(['mailto:support@example.test?subject=Help']);
    expect(browserOpened).toEqual([]);

  } finally {
    if (previousElectron) Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', previousElectron);
    else Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
    if (previousDesktop) Object.defineProperty(window, '__OPENCHAMBER_DESKTOP__', previousDesktop);
    else Reflect.deleteProperty(window, '__OPENCHAMBER_DESKTOP__');
    window.open = previousOpen;
  }
});

test('desktop file download links save through the runtime files API; the browser keeps them', async () => {
  const saved: Array<{ path: string; options: unknown }> = [];
  const apis = runtimeApis({
    runtime: { platform: 'web', isDesktop: false, isVSCode: false },
    files: {
      listDirectory: () => unavailable('listDirectory'),
      createDirectory: () => unavailable('createDirectory'),
      search: () => unavailable('search'),
      downloadFile: async (path, options) => { saved.push({ path, options }); },
    },
  });
  const previousElectron = Object.getOwnPropertyDescriptor(window, '__OPENCHAMBER_ELECTRON__');
  const download = '/api/fs/raw?path=C%3A%5Ctmp%5Creport.md&download=true&allowOutsideWorkspace=true';
  const clickLink = async (href: string) => {
    await act(() => root.render(null));
    await act(() => root.render(<I18nProvider>
      <MarkdownContent content={`[Download the report](${href})`} directory="/repo" mode="static" />
    </I18nProvider>));
    const link = host.querySelector('a');
    if (!link) throw new Error(`Missing rendered link for ${href}`);
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    // The APIs exist only while the click runs: a deferred settings save from rendering must not reach them.
    await act(() => {
      registerRuntimeAPIs(apis);
      try {
        link.dispatchEvent(click);
      } finally {
        registerRuntimeAPIs(null);
      }
    });
    return click.defaultPrevented;
  };
  try {
    expect(await clickLink(download)).toBe(false);
    expect(saved).toEqual([]);

    Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
    expect(await clickLink(download)).toBe(true);
    expect(saved).toEqual([{ path: 'C:\\tmp\\report.md', options: { allowOutsideWorkspace: true, directory: '/repo' } }]);

    await clickLink('/api/fs/raw?path=%2Frepo%2Fdata.bin');
    expect(saved).toHaveLength(1);
  } finally {
    if (previousElectron) Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', previousElectron);
    else Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
  }
});

test('in VS Code a file link the webview cannot check opens in the editor, and a failed name search is reported', async () => {
  const { toast } = await import('@/components/ui');
  let settle: (outcome: string) => void = () => undefined;
  const next = () => new Promise<string>((resolve) => { settle = resolve; });
  let outcome = next();
  const toastError = spyOn(toast, 'error').mockImplementation((message) => {
    settle(`toast: ${String(message)}`);
    return 'test-toast';
  });
  const apis = runtimeApis({
    runtime: { platform: 'vscode', isDesktop: false, isVSCode: true },
    files: {
      listDirectory: () => unavailable('listDirectory'),
      createDirectory: () => unavailable('createDirectory'),
      search: () => unavailable('search'),
    },
    // Tabs opened by the earlier tests save settings on a timer that can fire here.
    settings: { load: () => unavailable('settings.load'), save: async (changes) => changes },
    editor: {
      openFile: async (path) => { settle(`editor: ${path}`); },
      openDiff: async () => unavailable('openDiff'),
    },
  });
  try {
    await act(() => root.render(null));
    await act(() => root.render(<RuntimeAPIContext.Provider value={apis}>
      <I18nProvider>
        <MarkdownContent content="[a.ts](outside/a.ts) [unlisted.md](unlisted.md)" directory="/repo" mode="static" />
      </I18nProvider>
    </RuntimeAPIContext.Provider>));
    const [outside, unlisted] = host.querySelectorAll('a');
    if (!outside || !unlisted) throw new Error('Missing rendered links');
    registerRuntimeAPIs(apis);
    await act(async () => {
      outside.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(await outcome).toBe('editor: /repo/outside/a.ts');
      outcome = next();
      unlisted.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(await outcome).toBe('toast: Couldn\'t open unlisted.md');
    });
  } finally {
    registerRuntimeAPIs(null);
    toastError.mockRestore();
    await act(() => root.render(null));
  }
});
