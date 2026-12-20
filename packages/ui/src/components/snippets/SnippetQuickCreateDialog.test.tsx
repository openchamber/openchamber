import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { resetAppForRuntimeEndpointChange } from '@/apps/runtimeEndpointReset';
import { toast } from '@/components/ui';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';

const originalResolver = getRuntimeUrlResolver();
const originalFetch = globalThis.fetch;

let SnippetQuickCreateDialog: typeof import('./SnippetQuickCreateDialog')['SnippetQuickCreateDialog'];
let I18nProvider: typeof import('@/lib/i18n')['I18nProvider'];
let dom: Window;
let root: Root;
let host: HTMLDivElement;
const globals = new Map<string, PropertyDescriptor | undefined>();

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => { resolve = next; });
  return { promise, resolve };
};

const flushMicrotasks = async () => {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
};

const stubFetch = (handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): void => {
  globalThis.fetch = async (input, init) => handler(input, init);
};

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement, HTMLTextAreaElement: dom.HTMLTextAreaElement,
    HTMLButtonElement: dom.HTMLButtonElement, SVGElement: dom.SVGElement,
    Document: dom.Document, ShadowRoot: dom.ShadowRoot,
    Event: dom.Event, MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent,
    KeyboardEvent: dom.KeyboardEvent, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(values)) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  ({ I18nProvider } = await import('@/lib/i18n'));
  ({ SnippetQuickCreateDialog } = await import('./SnippetQuickCreateDialog'));
  const { createRoot } = await import('react-dom/client');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  useSnippetsStore.getState().resetForRuntimeSwitch();
  useDirectoryStore.setState({ currentDirectory: '/repo' });
  configureRuntimeUrlResolver({ apiBaseUrl: 'https://host-a.example' });
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  useSnippetsStore.getState().resetForRuntimeSwitch();
  globalThis.fetch = originalFetch;
  setRuntimeUrlResolver(originalResolver);
  await dom.happyDOM.close();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
});

describe('SnippetQuickCreateDialog runtime-switch isolation', () => {
  test('restores edited quick-create fields including scope across same-runtime transport reset and remount', async () => {
    stubFetch(async () => Response.json([]));
    switchRuntimeEndpoint({ apiBaseUrl: 'https://relay.example', runtimeKey: 'host:remote' });
    useSnippetsStore.getState().openQuickCreate({ name: 'initial', content: 'initial body' });

    await act(async () => {
      root.render(
        <I18nProvider>
          <SnippetQuickCreateDialog />
        </I18nProvider>,
      );
    });

    const nameInput = document.querySelector('input')!;
    const contentInput = document.querySelector('textarea')!;
    const scopeTrigger = document.querySelector<HTMLElement>('[role="combobox"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, 'edited-name');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(contentInput, 'edited body');
      contentInput.dispatchEvent(new Event('input', { bubbles: true }));
      scopeTrigger.click();
    });

    const projectOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.includes('Project'));
    expect(projectOption).toBeDefined();
    await act(async () => {
      projectOption!.click();
    });

    expect(useSnippetsStore.getState().quickCreateDraft).toEqual({
      name: 'edited-name',
      content: 'edited body',
      scope: 'project',
    });

    // Simulate a same-runtime transport switch (relay -> direct) and full component remount.
    await act(async () => {
      resetAppForRuntimeEndpointChange({
        apiBaseUrl: 'https://direct.example',
        previousApiBaseUrl: 'https://relay.example',
        runtimeKey: 'host:remote',
        previousRuntimeKey: 'host:remote',
      });
      root.render(null);
    });
    await act(async () => {
      root.render(
        <I18nProvider>
          <SnippetQuickCreateDialog />
        </I18nProvider>,
      );
    });

    expect(document.querySelector('input')?.value).toBe('edited-name');
    expect(document.querySelector('textarea')?.value).toBe('edited body');
    expect(document.querySelector('[role="combobox"]')?.textContent).toContain('Project');
  });

  test('a stale save from host A resolving after switching to host B does not close host B dialog or emit a toast', async () => {
    const errorToast = spyOn(toast, 'error').mockImplementation(() => 'toast');
    const successToast = spyOn(toast, 'success').mockImplementation(() => 'toast');
    const hostASave = deferred<Response>();
    let hostAPostCount = 0;
    stubFetch(async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/config/snippets')) return new Response(null, { status: 404 });
      if (request.method === 'POST' && url.origin === 'https://host-a.example') {
        hostAPostCount += 1;
        return hostASave.promise;
      }
      return Response.json([]);
    });

    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://host-a.example', runtimeKey: 'host:host-a' });
      useSnippetsStore.getState().openQuickCreate({ name: 'from-a', content: 'host A body' });

      await act(async () => {
        root.render(
          <I18nProvider>
            <SnippetQuickCreateDialog />
          </I18nProvider>,
        );
      });

      const form = document.querySelector('form');
      expect(form).not.toBeNull();

      await act(async () => {
        form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(hostAPostCount).toBe(1);

      await act(async () => {
        switchRuntimeEndpoint({ apiBaseUrl: 'http://127.0.0.1:4100', runtimeKey: 'local' });
        useSnippetsStore.getState().resetForRuntimeSwitch();
        useSnippetsStore.getState().openQuickCreate({ name: 'from-b', content: 'host B unsaved draft' });
      });

      expect(document.querySelector('input')?.value).toBe('from-b');
      expect(document.querySelector('textarea')?.value).toBe('host B unsaved draft');

      await act(async () => {
        hostASave.resolve(Response.json({ ok: true }));
        await flushMicrotasks();
      });

      expect(errorToast).not.toHaveBeenCalled();
      expect(successToast).not.toHaveBeenCalled();
      expect(useSnippetsStore.getState().quickCreate).toEqual({
        name: 'from-b',
        content: 'host B unsaved draft',
      });
      expect(document.querySelector('input')?.value).toBe('from-b');
      expect(document.querySelector('textarea')?.value).toBe('host B unsaved draft');
    } finally {
      errorToast.mockRestore();
      successToast.mockRestore();
    }
  });

  test('a late 409 error from host A after switching to host B does not close host B dialog or emit a toast', async () => {
    const errorToast = spyOn(toast, 'error').mockImplementation(() => 'toast');
    const successToast = spyOn(toast, 'success').mockImplementation(() => 'toast');
    const hostAConflict = deferred<Response>();
    let hostAPostCount = 0;
    stubFetch(async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/config/snippets')) return new Response(null, { status: 404 });
      if (request.method === 'POST' && url.origin === 'https://host-a.example') {
        hostAPostCount += 1;
        return hostAConflict.promise;
      }
      return Response.json([]);
    });

    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://host-a.example', runtimeKey: 'host:host-a' });
      useSnippetsStore.getState().openQuickCreate({ name: 'dup', content: 'host A body' });

      await act(async () => {
        root.render(
          <I18nProvider>
            <SnippetQuickCreateDialog />
          </I18nProvider>,
        );
      });

      const form = document.querySelector('form');
      expect(form).not.toBeNull();

      await act(async () => {
        form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(hostAPostCount).toBe(1);

      await act(async () => {
        switchRuntimeEndpoint({ apiBaseUrl: 'http://127.0.0.1:4100', runtimeKey: 'local' });
        useSnippetsStore.getState().resetForRuntimeSwitch();
        useSnippetsStore.getState().openQuickCreate({ name: 'from-b', content: 'host B unsaved draft' });
      });

      expect(document.querySelector('input')?.value).toBe('from-b');
      expect(document.querySelector('textarea')?.value).toBe('host B unsaved draft');

      await act(async () => {
        hostAConflict.resolve(Response.json({ error: 'Snippet "dup" already exists' }, { status: 409 }));
        await flushMicrotasks();
      });

      expect(errorToast).not.toHaveBeenCalled();
      expect(successToast).not.toHaveBeenCalled();
      expect(useSnippetsStore.getState().quickCreate).toEqual({
        name: 'from-b',
        content: 'host B unsaved draft',
      });
      expect(document.querySelector('input')?.value).toBe('from-b');
      expect(document.querySelector('textarea')?.value).toBe('host B unsaved draft');
    } finally {
      errorToast.mockRestore();
      successToast.mockRestore();
    }
  });

  test('saves against the explicit directory when opened from a pinned side chat', async () => {
    const sideDir = '/nodes/f0f00f5875a1/home/dev/side';
    const postUrls: string[] = [];
    stubFetch(async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/config/snippets')) return new Response(null, { status: 404 });
      if (request.method === 'POST') {
        postUrls.push(request.url);
        return Response.json({ ok: true });
      }
      return Response.json([]);
    });

    switchRuntimeEndpoint({ apiBaseUrl: 'https://host-a.example', runtimeKey: 'host:host-a' });
    useDirectoryStore.setState({ currentDirectory: '/repo-main' });
    useSnippetsStore.getState().openQuickCreate({ name: 'side-snip', content: 'side body', directory: sideDir });

    await act(async () => {
      root.render(
        <I18nProvider>
          <SnippetQuickCreateDialog />
        </I18nProvider>,
      );
    });

    const form = document.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushMicrotasks();
    });

    expect(postUrls).toHaveLength(1);
    expect(new URL(postUrls[0]).searchParams.get('directory')).toBe(sideDir);
    expect(useSnippetsStore.getState().quickCreate).toBeNull();
  });

  test('reopening quick create with a new request resets local form fields to the new request', async () => {
    stubFetch(async () => Response.json([]));
    switchRuntimeEndpoint({ apiBaseUrl: 'https://host-a.example', runtimeKey: 'host:host-a' });
    useSnippetsStore.getState().openQuickCreate({ name: 'first-name', content: 'first body' });

    await act(async () => {
      root.render(
        <I18nProvider>
          <SnippetQuickCreateDialog />
        </I18nProvider>,
      );
    });

    expect(document.querySelector('input')?.value).toBe('first-name');
    expect(document.querySelector('textarea')?.value).toBe('first body');

    await act(async () => {
      useSnippetsStore.getState().closeQuickCreate();
      useSnippetsStore.getState().openQuickCreate({ name: 'second-name', content: 'second body' });
    });

    expect(document.querySelector('input')?.value).toBe('second-name');
    expect(document.querySelector('textarea')?.value).toBe('second body');
    expect(document.querySelector('[role="combobox"]')?.textContent).toContain('Global');
  });

  test('a stale 409 from an earlier quick-create request emits no toast when reopened on the same runtime', async () => {
    const errorToast = spyOn(toast, 'error').mockImplementation(() => 'toast');
    const successToast = spyOn(toast, 'success').mockImplementation(() => 'toast');
    const firstSave = deferred<Response>();
    let postCount = 0;
    stubFetch(async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/config/snippets')) return new Response(null, { status: 404 });
      if (request.method === 'POST') {
        postCount += 1;
        return firstSave.promise;
      }
      return Response.json([]);
    });

    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://host-a.example', runtimeKey: 'host:host-a' });
      useSnippetsStore.getState().openQuickCreate({ name: 'dup', content: 'first body' });

      await act(async () => {
        root.render(
          <I18nProvider>
            <SnippetQuickCreateDialog />
          </I18nProvider>,
        );
      });

      const form = document.querySelector('form')!;
      await act(async () => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(postCount).toBe(1);

      await act(async () => {
        useSnippetsStore.getState().closeQuickCreate();
        useSnippetsStore.getState().openQuickCreate({ name: 'fresh', content: 'fresh body' });
      });

      expect(document.querySelector('input')?.value).toBe('fresh');
      expect(document.querySelector('textarea')?.value).toBe('fresh body');

      await act(async () => {
        firstSave.resolve(Response.json({ error: 'Snippet "dup" already exists' }, { status: 409 }));
        await flushMicrotasks();
      });

      expect(errorToast).not.toHaveBeenCalled();
      expect(successToast).not.toHaveBeenCalled();
      expect(useSnippetsStore.getState().quickCreate).toEqual({ name: 'fresh', content: 'fresh body' });
    } finally {
      errorToast.mockRestore();
      successToast.mockRestore();
    }
  });
  test('preserves saving state across a same-runtime remount while a save POST is in flight', async () => {
    const saveResponse = deferred<Response>();
    stubFetch(async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/config/snippets')) return new Response(null, { status: 404 });
      if (request.method === 'POST') return saveResponse.promise;
      return Response.json([]);
    });

    switchRuntimeEndpoint({ apiBaseUrl: 'https://relay.example', runtimeKey: 'host:remote' });
    useSnippetsStore.getState().openQuickCreate({ name: 'saving-snip', content: 'body' });

    await act(async () => {
      root.render(
        <I18nProvider>
          <SnippetQuickCreateDialog />
        </I18nProvider>,
      );
    });

    const form = document.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(useSnippetsStore.getState().quickCreateSaving).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);

    // Same-runtime transport switch and remount while POST is still pending.
    await act(async () => {
      resetAppForRuntimeEndpointChange({
        apiBaseUrl: 'https://direct.example',
        previousApiBaseUrl: 'https://relay.example',
        runtimeKey: 'host:remote',
        previousRuntimeKey: 'host:remote',
      });
      root.render(null);
    });
    await act(async () => {
      root.render(
        <I18nProvider>
          <SnippetQuickCreateDialog />
        </I18nProvider>,
      );
    });

    expect(useSnippetsStore.getState().quickCreateSaving).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);

    await act(async () => {
      saveResponse.resolve(Response.json({ ok: true }));
      await flushMicrotasks();
    });
    expect(useSnippetsStore.getState().quickCreate).toBeNull();
    expect(useSnippetsStore.getState().quickCreateSaving).toBe(false);
  });
});
