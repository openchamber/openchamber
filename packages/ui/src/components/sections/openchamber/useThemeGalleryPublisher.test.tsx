import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

test('uploads only after consent, then opens the gallery from a click', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const uploads: string[] = [];
  const opened: string[] = [];
  let uploadStatus = 503;
  Object.assign(browser, { open: (url: string) => { opened.push(url); return null; } });
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent,
    MutationObserver: browser.MutationObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string | URL) => {
      const url = String(input);
      if (url.startsWith('https://api.openchamber.dev')) {
        uploads.push(url);
        return Response.json({ id: '3f2b8a52-6f0e-4c1b-9d57-0a4c2f7e9b11' }, { status: uploadStatus });
      }
      if (url.endsWith('/package')) return new Response(new Uint8Array([1, 2, 3]));
      return Response.json({}, { status: 404 });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { useThemeGalleryPublisher } = await import('./useThemeGalleryPublisher');
  function Fixture() {
    const { publish, dialog } = useThemeGalleryPublisher();
    return <><button type="button" onClick={() => publish('my-theme', 'My Theme')}>Start</button>{dialog}</>;
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const button = (label: string) => [...document.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === label);
  const press = (label: string) => act(async () => {
    const target = button(label);
    if (!target) throw new Error(`No button: ${label}`);
    target.click();
  });
  const settle = async (label: string) => {
    for (let attempt = 0; attempt < 100 && (!button(label) || button(label)?.disabled); attempt += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    }
  };
  try {
    await act(async () => root.render(<I18nProvider><Fixture /></I18nProvider>));
    await press('Start');
    expect(document.body.textContent).toContain('Share My Theme in the gallery?');
    expect(document.body.textContent).toContain('You can preview it there before submitting it for review.');
    expect(document.body.textContent).toContain('Public nickname');
    expect(button('Continue on website')?.disabled).toBe(true);
    await press('Cancel');
    expect(uploads).toEqual([]);

    const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
    const identity = { provider: 'github', instance: 'github.com' };
    const key = getSourceControlAuthKey(identity);
    const before = useSourceControlAuthStore.getState().entries;
    useSourceControlAuthStore.setState({ entries: { [key]: {
      hasChecked: true, isLoading: false, status: { ...identity, connected: true, status: 'connected',
        user: { ...identity, id: '1', username: 'ocean' }, accounts: [] }
    } } });
    await press('Start');
    useSourceControlAuthStore.setState({ entries: before });
    expect(document.querySelector('input')?.value).toBe('ocean');
    await press('Continue on website');
    await settle('Continue on website');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Could not transfer the theme');

    uploadStatus = 200;
    await press('Continue on website');
    await settle('Open openchamber.dev');
    expect(uploads).toHaveLength(2);
    expect(opened).toEqual([]);
    await press('Open openchamber.dev');
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain('&nickname=ocean');
    expect(opened[0]).toContain('https://openchamber.dev/themes/#draft=3f2b8a52-6f0e-4c1b-9d57-0a4c2f7e9b11.');
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
