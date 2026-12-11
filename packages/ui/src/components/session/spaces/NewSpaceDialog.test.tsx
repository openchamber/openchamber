import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

// A new space belongs to the server visit it was asked in. When the creation
// fails after the window switched away and back, the dialog shows no error for
// it; without a switch, it does.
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

// The host offers one Docker place and answers the creation with a failure
// once `answer` is called. Every other read gets nothing.
const spacesHost = () => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  let sent = () => {};
  const sending = new Promise<void>((resolve) => { sent = resolve; });
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/openchamber/spaces/places') {
      return Response.json({ places: [{ id: 'docker', machine: null, available: true, hostIsolation: true, version: '', setup: null }] });
    }
    if (url.pathname === '/api/openchamber/spaces' && init?.method === 'POST') {
      sent();
      await answered;
      return Response.json({ code: 'space_create_failed', message: 'the host refused' }, { status: 500 });
    }
    return new Response(null, { status: 404 });
  }, originalFetch);
  return { answer, sending };
};

const render = async () => {
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { NewSpaceDialog } = await import('./NewSpaceDialog');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<I18nProvider><NewSpaceDialog open onOpenChange={() => {}} project={{ id: 'project-1', path: '/home/me/app' }} /></I18nProvider>));
  const submit = () => Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('Create space'));
  for (let turn = 0; turn < 20 && submit()?.disabled !== false; turn += 1) await act(async () => {});
  return {
    create: () => act(async () => { submit()?.click(); }),
    error: () => document.querySelector('.text-status-error')?.textContent ?? null,
    unmount: () => act(async () => root.unmount()),
  };
};

for (const switched of [false, true]) test(`a space creation that fails after ${switched ? 'a switch away and back shows no error' : 'no switch shows its error'}`, async () => {
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const homeKey = getRuntimeKey();
  const host = spacesHost();
  const view = await render();
  try {
    await view.create();
    await host.sending;
    if (switched) {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
    await act(async () => { host.answer(); });
    for (let turn = 0; turn < 10; turn += 1) await act(async () => {});
    expect(view.error() === null).toBe(switched);
  } finally {
    host.answer();
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    await view.unmount();
  }
});
