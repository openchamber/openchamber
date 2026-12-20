import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { WorkerPoolManager } from '@pierre/diffs/worker';

// Bun does not implement Vite's worker URL imports.
plugin({ name: 'diff-worker-provider-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({
    contents: `export default ${JSON.stringify(import.meta.resolve('@pierre/diffs/worker/worker.js'))};`,
    loader: 'js',
  }));
} });

const mountView = async (onPool: (pool: WorkerPoolManager) => void, themeIds = { light: 'openchamber-light', dark: 'openchamber-dark' }) => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage, getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const domClasses = Object.fromEntries(Object.getOwnPropertyNames(dom)
    .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Text|Document|DocumentFragment|ShadowRoot|DOMRect|MutationObserver|ResizeObserver|IntersectionObserver|CSSStyleSheet|customElements)$/.test(name))
    .map((name) => [name, Object.getOwnPropertyDescriptor(dom, name)?.value]));
  for (const [name, value] of Object.entries({ ...domClasses, ...globals })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const { createRoot } = await import('react-dom/client');
  const { disposeHighlighter } = await import('@pierre/diffs');
  // Each case starts as a fresh page does: no highlighter loaded and no theme resolved.
  await disposeHighlighter();
  const { DiffWorkerProvider, terminateWorkerPoolsForTests, useWorkerPool } = await import('./DiffWorkerProvider');
  const { ensurePierreThemeRegistered } = await import('@/lib/shiki/appThemeRegistry');
  const { themes } = await import('@/lib/theme/themes');
  const { ThemeSystemContext } = await import('./theme-system-context');
  const light = themes.find((theme) => theme.metadata.id === themeIds.light);
  const dark = themes.find((theme) => theme.metadata.id === themeIds.dark);
  if (!light || !dark) throw new Error('the test names a theme the app does not ship');
  const appTheme = { light: ensurePierreThemeRegistered(light), dark: ensurePierreThemeRegistered(dark) };
  const noThemeChange = (): never => { throw new Error('Unexpected theme change'); };
  const themeContext = {
    currentTheme: dark, availableThemes: themes, customThemeIds: [], customThemesLoading: false,
    setTheme: noThemeChange, reloadCustomThemes: noThemeChange, importTheme: noThemeChange, deleteImportedTheme: noThemeChange,
    isSystemPreference: false, setSystemPreference: noThemeChange, themeMode: 'dark', setThemeMode: noThemeChange,
    lightThemeId: light.metadata.id, darkThemeId: dark.metadata.id,
    setLightThemePreference: noThemeChange, setDarkThemePreference: noThemeChange,
  } satisfies import('./theme-system-context').ThemeContextValue;

  let received = false;
  const View = () => {
    const pool = useWorkerPool('unified');
    React.useEffect(() => {
      if (!pool || received) return;
      received = true;
      onPool(pool);
    }, [pool]);
    return null;
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(
    <ThemeSystemContext.Provider value={themeContext}><DiffWorkerProvider><View /></DiffWorkerProvider></ThemeSystemContext.Provider>,
  ));
  const deadline = performance.now() + 20_000;
  while (!received && performance.now() < deadline) {
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });
  }

  return {
    appTheme,
    received: () => received,
    unmount: async () => {
      await act(async () => root.unmount());
      await terminateWorkerPoolsForTests();
      await dom.happyDOM.abort();
      for (const [name, value] of originals) {
        if (value) Object.defineProperty(globalThis, name, value);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
};

test('the worker pool a view receives already highlights in the theme the app shows', async () => {
  let theme: unknown;
  const view = await mountView((pool) => { theme = pool.getDiffRenderOptions().theme; }, { light: 'flexoki-light', dark: 'flexoki-dark' });
  try {
    expect(view.received()).toBe(true);
    expect(theme).toEqual(view.appTheme);
  } finally {
    await view.unmount();
  }
}, 30_000);

test('a diff replaced while its first highlight loads still finishes that highlight', async () => {
  const { DiffHunksRenderer, parseDiffFromFile } = await import('@pierre/diffs');
  const diff = parseDiffFromFile(
    { name: 'value.ts', contents: 'export const value = 1;\n' },
    { name: 'value.ts', contents: 'export const value = 2;\n' },
  );
  const { ensurePierreThemeRegistered } = await import('@/lib/shiki/appThemeRegistry');
  const { getDefaultTheme } = await import('@/lib/theme/themes');
  const appTheme = { light: ensurePierreThemeRegistered(getDefaultTheme(false)), dark: ensurePierreThemeRegistered(getDefaultTheme(true)) };
  let outcome: Promise<string> | undefined;
  const view = await mountView((pool) => {
    const renderer = new DiffHunksRenderer({ theme: appTheme }, undefined, undefined, pool);
    outcome = renderer.asyncRender(diff).then(() => 'highlighted', (error: unknown) => String(error));
    renderer.cleanUp();
  });
  try {
    expect(view.received()).toBe(true);
    expect(await outcome).toBe('highlighted');
  } finally {
    await view.unmount();
  }
}, 30_000);
