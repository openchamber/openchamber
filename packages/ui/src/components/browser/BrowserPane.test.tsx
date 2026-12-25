import { expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import * as controlClient from '@/lib/browser/controlClient';
import { I18nProvider } from '@/lib/i18n';
import { BrowserFrame } from './BrowserFrame';
import { BrowserPane, type BrowserPaneProps } from './BrowserPane';

for (const ownerSessionId of [null, 'session-fixture']) {
  test(`renders popup permission for ${ownerSessionId === null ? 'user' : 'agent'} browser tabs`, async () => {
    const dom = new Window({ url: 'http://localhost/' });
    const globals = {
      window: Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'desktop' } }),
      document: dom.document,
      navigator: dom.navigator,
      localStorage: dom.localStorage,
      Element: dom.Element,
      HTMLElement: dom.HTMLElement,
      ResizeObserver: dom.ResizeObserver,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const descriptors = Object.getOwnPropertyDescriptors(globalThis);
    Object.assign(globalThis, globals);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const props: BrowserPaneProps = {
      initialUrl: 'about:blank',
      directory: '/fixture',
      siteDirectory: '/fixture',
      tabID: 'popup-test',
      ownerSessionId,
      visible: true,
    };
    try {
      await act(async () => root.render(
        <I18nProvider>
          <ThemeSystemProvider>
            <BrowserPane {...props} />
          </ThemeSystemProvider>
        </I18nProvider>,
      ));
      const webview = dom.document.querySelector('webview');
      expect(webview).not.toBeNull();
      expect(webview?.hasAttribute('allowpopups')).toBe(true);
      expect(webview?.getAttribute('webpreferences')).toBe(
        ownerSessionId === null ? null : 'backgroundThrottling=no',
      );
    } finally {
      await act(async () => root.unmount());
      await dom.happyDOM.close();
      for (const key of Object.keys(globals)) {
        const descriptor = descriptors[key];
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
}

test('mobile iframe preview returns to dev-server discovery with toolbar and Android Back', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const handlers = new Map<string, () => boolean>();
  const button = (label: string) => dom.document.querySelector(`[aria-label="${label}"]`);
  const loadingShown = () => dom.document.querySelector('[role="progressbar"]') !== null;
  const clickButton = (label: string) => {
    const element = button(label);
    expect(element).not.toBeNull();
    element?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }));
  };
  try {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemProvider>
          <BrowserPane
            initialUrl="https://example.com/"
            directory="/fixture"
            siteDirectory="/fixture"
            tabID="mobile-preview"
            ownerSessionId={null}
            visible={false}
            showHome
            registerBackHandler={(handler) => {
              if (handler) handlers.set('preview', handler);
              else handlers.delete('preview');
            }}
          />
        </ThemeSystemProvider>
      </I18nProvider>,
    ));
    expect(dom.document.querySelector('iframe')?.getAttribute('src')).toBe('https://example.com/');
    expect(button('Back')?.hasAttribute('disabled')).toBe(false);
    expect(loadingShown()).toBe(true);
    expect(dom.document.querySelector('[role="progressbar"]')?.getAttribute('data-state')).toBe('loading');
    await act(async () => { dom.document.querySelector('iframe')?.dispatchEvent(new dom.Event('load')); });
    expect(loadingShown()).toBe(false);

    // Reload stays Reload and starts a fresh wait for the new frame.
    await act(async () => clickButton('Reload'));
    expect(loadingShown()).toBe(true);
    await act(async () => { dom.document.querySelector('iframe')?.dispatchEvent(new dom.Event('load')); });
    expect(loadingShown()).toBe(false);

    // The page navigated inside the frame: the WebView steps back there, the
    // app's guard stays on top, and the preview keeps the page.
    expect(JSON.stringify(dom.history.state)).toContain('__openchamberPreviewFrame');
    const realBack = dom.history.back.bind(dom.history);
    dom.history.back = () => {};
    await act(async () => clickButton('Back'));
    expect(dom.document.querySelector('iframe')?.getAttribute('src')).toBe('https://example.com/');
    dom.history.back = realBack;

    // Nothing left inside the page: the WebView leaves the guard, and the
    // preview takes its own step back, to the server list.
    await act(async () => clickButton('Back'));
    await act(async () => { await new Promise((resolve) => dom.setTimeout(resolve, 0)); });
    expect(dom.document.querySelector('iframe')).toBeNull();
    expect(dom.document.body.textContent).toContain('Web browser');
    expect(button('Back')?.hasAttribute('disabled')).toBe(true);

    // The same address mounts a new frame, which loads again.
    await act(async () => clickButton('Forward'));
    expect(dom.document.querySelector('iframe')?.getAttribute('src')).toBe('https://example.com/');
    expect(loadingShown()).toBe(true);

    await act(async () => { expect(handlers.get('preview')?.()).toBe(true); });
    expect(dom.document.querySelector('iframe')).toBeNull();
    expect(handlers.get('preview')?.()).toBe(false);

    await act(async () => clickButton('Forward'));
    await act(async () => clickButton('Running dev servers'));
    expect(dom.document.querySelector('iframe')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('iframe loading strip settles when the frame never reports load, and a late load clears it', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const strip = () => dom.document.querySelector('[role="progressbar"]');
  try {
    await act(async () => root.render(
      <I18nProvider>
        <BrowserFrame src="https://example.com/" title="Page" waitMs={0} />
      </I18nProvider>,
    ));
    // The wait is over but the outcome is unknown: the strip stays, quiet,
    // and the frame keeps its page loading.
    expect(strip()?.getAttribute('data-state')).toBe('waiting');
    expect(dom.document.querySelector('iframe')?.getAttribute('src')).toBe('https://example.com/');

    await act(async () => { dom.document.querySelector('iframe')?.dispatchEvent(new dom.Event('load')); });
    expect(strip()).toBeNull();
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('iframe loading strip releases the shared clock once the wait runs out', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  jest.useFakeTimers();
  const setIntervalSpy = spyOn(dom, 'setInterval');
  const clearIntervalSpy = spyOn(dom, 'clearInterval');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const strip = () => dom.document.querySelector('[role="progressbar"]');
  try {
    await act(async () => root.render(
      <I18nProvider>
        <BrowserFrame src="https://example.com/" title="Page" waitMs={3000} />
      </I18nProvider>,
    ));
    expect(strip()?.getAttribute('data-state')).toBe('loading');
    expect(setIntervalSpy.mock.calls.length).toBe(1);

    await act(async () => { jest.advanceTimersByTime(4000); });
    expect(strip()?.getAttribute('data-state')).toBe('waiting');
    // The only interval the clock started is stopped, and nothing restarts it.
    expect(clearIntervalSpy.mock.calls.length).toBe(1);
    expect(setIntervalSpy.mock.calls.length).toBe(1);

    await act(async () => { dom.document.querySelector('iframe')?.dispatchEvent(new dom.Event('load')); });
    expect(strip()).toBeNull();
  } finally {
    await act(async () => root.unmount());
    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
    jest.useRealTimers();
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('a machine preview the hub could not open shows the failure with a retry, never the bare loopback page', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const answers = [
    new Response('{"code":"node_unreachable"}', { status: 503 }),
    new Response('{"url":"http://openchamber-preview.localhost:49152"}', { status: 200 }),
  ];
  const asked: string[] = [];
  const fetchStub = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('/api/dev-servers')) {
      return Response.json({ servers: [{ port: 5173, url: 'http://localhost:5173/', command: 'vite' }] });
    }
    if (!url.includes('/api/openchamber/nodes/preview-listeners')) return new Response('{}', { status: 404 });
    asked.push(url);
    return answers.shift() ?? new Response('{}', { status: 503 });
  });
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const machine = '/nodes/a1b2c3d4e5f6/home/me/app';
  const settle = () => act(async () => { await new Promise((resolve) => dom.setTimeout(resolve, 0)); });
  try {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemProvider>
          <BrowserPane initialUrl="http://localhost:5173/" directory={machine} siteDirectory={machine} tabID="machine-preview" ownerSessionId={null} visible />
        </ThemeSystemProvider>
      </I18nProvider>,
    ));
    await settle();
    await settle();
    expect(asked).toHaveLength(1);
    expect(dom.document.querySelector('iframe')).toBeNull();
    expect(dom.document.body.textContent).toContain('This dev server could not be reached');
    const retry = [...dom.document.querySelectorAll('button')].find((element) => element.textContent === 'Retry');
    expect(retry).toBeDefined();

    await act(async () => { retry?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true })); });
    await settle();
    await settle();
    expect(asked).toHaveLength(2);
    expect(dom.document.querySelector('iframe')?.getAttribute('src')).toBe('http://openchamber-preview.localhost:49152/');
  } finally {
    fetchStub.mockRestore();
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('an upload staged or matched to its input after the agent stopped waiting never reaches the page, and one staged in time does', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  let now = 1_000;
  let stagingMs = 0;
  let lookupMs = 0;
  const driven: string[] = [];
  const invoke = async (command: string, args: { op?: string }) => {
    if (command === 'desktop_browser_stage_upload') {
      now += stagingMs;
      return { paths: ['/staged/report.txt'] };
    }
    if (command !== 'desktop_browser_drive') return {};
    driven.push(args.op ?? '');
    if (args.op === 'frames') return [{ frameId: 'top', parentFrameId: null, url: 'http://localhost/' }];
    if (args.op === 'evaluate') {
      now += lookupMs;
      return { value: { ok: true, multiple: false } };
    }
    return null;
  };
  const globals = {
    window: Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'desktop' }, __OPENCHAMBER_DESKTOP__: { invoke } }),
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    ResizeObserver: dom.ResizeObserver,
    Blob: dom.Blob,
    FileReader: dom.FileReader,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const register = spyOn(controlClient, 'registerBrowserController').mockImplementation(() => () => {});
  const fetchStub = spyOn(globalThis, 'fetch').mockImplementation(async (input) => (
    String(input instanceof Request ? input.url : input).includes('/api/browser-control/uploads/')
      ? new Response('hello')
      : new Response('{}', { status: 404 })
  ));
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  let clock: { mockRestore: () => void } | undefined;
  try {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemProvider>
          <BrowserPane initialUrl="about:blank" directory="/fixture" siteDirectory="/fixture" tabID="upload-test" ownerSessionId={null} visible />
        </ThemeSystemProvider>
      </I18nProvider>,
    ));
    const webview = dom.document.querySelector('webview');
    if (!webview) throw new Error('The pane rendered no webview');
    Object.assign(webview, { isLoading: () => false, getWebContentsId: () => 7, getURL: () => 'http://localhost/', getTitle: () => 'Page' });
    await act(async () => { webview.dispatchEvent(new dom.Event('dom-ready')); });
    clock = spyOn(Date, 'now').mockImplementation(() => now);

    const upload = async (expiresAt: number | null, takesMs: number) => {
      now = 1_000;
      stagingMs = takesMs;
      driven.length = 0;
      const controller = register.mock.calls.at(-1)?.[0];
      if (!controller) throw new Error('The pane registered no controller');
      let outcome = '';
      await act(async () => {
        outcome = await controller.run('browser.upload', {
          selector: '#file',
          upload: { token: 'ticket', files: [{ name: 'report.txt', size: 5 }] },
        }, null, expiresAt).then((answer) => JSON.stringify(answer), String);
      });
      return outcome;
    };

    expect(await upload(21_000, 30_000)).toContain('did not start in time');
    expect(driven).not.toContain('setFiles');

    lookupMs = 30_000;
    expect(await upload(21_000, 5_000)).toContain('did not take the input in time');
    expect(driven).not.toContain('setFiles');
    lookupMs = 0;

    expect(await upload(21_000, 5_000)).toContain('"uploaded":1');
    expect(driven).toContain('setFiles');

    expect(await upload(null, 30_000)).toContain('"uploaded":1');
    expect(driven).toContain('setFiles');
  } finally {
    clock?.mockRestore();
    await act(async () => root.unmount());
    register.mockRestore();
    fetchStub.mockRestore();
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('a slow tunnel for the start address does not replace an address opened meanwhile', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  let openTunnel: (result: { localPort: number }) => void = () => {};
  const invoke = async (command: string) => (
    command === 'desktop_dev_tunnel_open' ? new Promise((resolve) => { openTunnel = resolve; }) : {}
  );
  const globals = {
    window: Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'desktop' }, __OPENCHAMBER_DESKTOP__: { invoke } }),
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Event: dom.Event,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const fetchStub = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const machine = '/nodes/a1b2c3d4e5f6/home/me/app';
  const settle = () => act(async () => { await new Promise((resolve) => dom.setTimeout(resolve, 0)); });
  try {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemProvider>
          <BrowserPane initialUrl="http://localhost:5173/" directory={machine} siteDirectory={machine} tabID="slow-tunnel" ownerSessionId={null} visible />
        </ThemeSystemProvider>
      </I18nProvider>,
    ));
    await settle();
    const address = dom.document.querySelector('form input');
    const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
    if (!address || !setValue) throw new Error('The pane has no address field');
    // react-dom loaded before this window existed, so it watches a field through focus and keys.
    await act(async () => { address.dispatchEvent(new dom.Event('focusin', { bubbles: true })); });
    await act(async () => {
      setValue.call(address, 'https://example.com/');
      address.dispatchEvent(new dom.KeyboardEvent('keyup', { bubbles: true }));
    });
    await act(async () => { address.closest('form')?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true })); });
    await settle();
    const src = () => dom.document.querySelector('webview')?.getAttribute('src');
    expect(src()).toBe('https://example.com/');

    await act(async () => { openTunnel({ localPort: 49152 }); });
    await settle();
    expect(src()).toBe('https://example.com/');
  } finally {
    fetchStub.mockRestore();
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('while a failed tunnel covers the page, Reload retries it and Back and Forward are off', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  let tunnelRequests = 0;
  let tunnelWorks = false;
  const invoke = async (command: string) => {
    if (command !== 'desktop_dev_tunnel_open') return {};
    tunnelRequests += 1;
    if (!tunnelWorks) throw new Error('refused');
    return { localPort: 49152 };
  };
  const globals = {
    window: Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'desktop' }, __OPENCHAMBER_DESKTOP__: { invoke } }),
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Event: dom.Event,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const fetchStub = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const machine = '/nodes/a1b2c3d4e5f6/home/me/app';
  const settle = () => act(async () => { await new Promise((resolve) => dom.setTimeout(resolve, 0)); });
  const button = (label: string) => dom.document.querySelector(`[aria-label="${label}"]`);
  try {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemProvider>
          <BrowserPane initialUrl="https://example.com/" directory={machine} siteDirectory={machine} tabID="failed-tunnel" ownerSessionId={null} visible />
        </ThemeSystemProvider>
      </I18nProvider>,
    ));
    await settle();
    const webview = dom.document.querySelector('webview');
    if (!webview) throw new Error('The pane has no view');
    let reloads = 0;
    const loaded: string[] = [];
    const reload = () => { reloads += 1; };
    Object.assign(webview, {
      reload, reloadIgnoringCache: reload, loadURL: (url: string) => { loaded.push(url); }, getURL: () => 'https://example.com/', getTitle: () => '', isLoading: () => false,
      canGoBack: () => true, canGoForward: () => true,
    });
    await act(async () => { webview.dispatchEvent(new dom.Event('did-stop-loading')); });
    expect(button('Back')?.hasAttribute('disabled')).toBe(false);
    expect(button('Forward')?.hasAttribute('disabled')).toBe(false);

    // A link in the page to a dev server on the machine is reopened through a tunnel.
    await act(async () => {
      webview.dispatchEvent(Object.assign(new dom.Event('will-navigate', { cancelable: true }), { url: 'http://localhost:5199/' }));
    });
    await settle();
    expect(tunnelRequests).toBe(1);
    expect(button('Back')?.hasAttribute('disabled')).toBe(true);
    expect(button('Forward')?.hasAttribute('disabled')).toBe(true);

    tunnelWorks = true;
    await act(async () => { button('Reload')?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(reloads).toBe(0);
    expect(tunnelRequests).toBe(2);
    expect(loaded).toEqual(['http://openchamber-preview.localhost:49152/']);
    expect(button('Back')?.hasAttribute('disabled')).toBe(false);
  } finally {
    fetchStub.mockRestore();
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('Reload prepares a space again after its preview could not be prepared', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  let prepareWorks = false;
  const invoke = async (command: string) => {
    if (command === 'desktop_space_preview_prepare' && !prepareWorks) throw new Error('not running');
    return command === 'desktop_dev_tunnel_open' ? { localPort: 49153 } : {};
  };
  const globals = {
    window: Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'desktop' }, __OPENCHAMBER_DESKTOP__: { invoke } }),
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Event: dom.Event,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const fetchStub = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const space = '/spaces/a1b2c3d4e5f6/workspace';
  const settle = () => act(async () => { await new Promise((resolve) => dom.setTimeout(resolve, 0)); });
  const button = (label: string) => dom.document.querySelector(`[aria-label="${label}"]`);
  try {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemProvider>
          <BrowserPane initialUrl="http://localhost:5201/" directory={space} siteDirectory={space} tabID="space-prepare" ownerSessionId={null} visible />
        </ThemeSystemProvider>
      </I18nProvider>,
    ));
    await settle();
    expect(dom.document.querySelector('webview')).toBeNull();

    prepareWorks = true;
    await act(async () => { button('Reload')?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(dom.document.querySelector('webview')?.getAttribute('src')).toBe('http://openchamber-preview.localhost:49153/');
  } finally {
    fetchStub.mockRestore();
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
