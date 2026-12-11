import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

// Turning spaces off belongs to the server visit it was asked in. When the
// window switches during its impact check, nothing is turned off on the next
// server; when it switches away and back before the answer, the answer changes
// nothing of the visit it lands in: spaces stay on, and a space request the
// first server's draft holds keeps its space.
let dom: Window;
const originalFetch = globalThis.fetch;

beforeEach(() => {
  dom = new Window({ url: 'http://localhost/' });
  const domClasses = Object.fromEntries(Object.getOwnPropertyNames(dom)
    .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Document|DocumentFragment|ShadowRoot|Text)$/.test(name))
    .map((name) => [name, Object.getOwnPropertyDescriptor(dom, name)?.value]));
  Object.assign(globalThis, {
    ...domClasses, window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  dom.close();
});

// The switch route answers the impact check and the change; the `held` one
// waits until `answer` is called.
const switchHost = (held: 'GET' | 'PUT') => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  let sent = () => {};
  const sending = new Promise<void>((resolve) => { sent = resolve; });
  const changes: string[] = [];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname !== '/api/openchamber/spaces/switch') return new Response(null, { status: 404 });
    const method = init?.method ?? 'GET';
    if (method === 'PUT') changes.push(url.origin);
    if (method === held) {
      sent();
      await answered;
    }
    return method === 'GET' ? Response.json({ enabled: true, spaces: [] }) : Response.json({ enabled: false, stopped: [], stillRunning: [] });
  }, originalFetch);
  return { answer, sending, changes };
};

const render = async () => {
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { IsolatedSpacesSettings } = await import('./IsolatedSpacesSettings');
  useUIStore.setState({ isolatedSpacesEnabled: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<I18nProvider><IsolatedSpacesSettings /></I18nProvider>));
  return {
    turnOff: () => act(async () => { container.querySelector<HTMLElement>('[data-settings-item="general.isolated-spaces"]')?.click(); }),
    unmount: () => act(async () => root.unmount()),
  };
};

for (const [held, route] of [['GET', 'to another server'], ['PUT', 'away and back']] as const) test(`turning spaces off whose ${held === 'GET' ? 'impact check' : 'change'} answers after a switch ${route} changes nothing`, async () => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { noteSpaceCreationRequest, spaceOfCreationRequest } = await import('@/lib/spaces/space-creation-requests');
  const homeKey = getRuntimeKey();
  const host = switchHost(held);
  noteSpaceCreationRequest('request-on-first', 'a1b2c3d4e5f6');
  const view = await render();
  try {
    await view.turnOff();
    await host.sending;
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    await act(async () => { host.answer(); });
    expect({ enabled: useUIStore.getState().isolatedSpacesEnabled, space: spaceOfCreationRequest('request-on-first'), changes: host.changes.length })
      .toEqual({ enabled: true, space: 'a1b2c3d4e5f6', changes: held === 'GET' ? 0 : 1 });
  } finally {
    host.answer();
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    await view.unmount();
  }
});
