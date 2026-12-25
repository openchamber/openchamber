import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { I18nProvider } from '@/lib/i18n';
import { invalidateSettingsCache, loadDesktopSettings } from '@/lib/persistence';
import type { SettingsUpdatePayload } from '@/lib/api/types';
import { opencodeClient } from '@/lib/opencode/client';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useUIStore } from '@/stores/useUIStore';
import { ChildStoreManager } from '@/sync/child-store';
import { createEventRoutingIndex, handleEvent } from '@/sync/sync-context';
import { OpenCodeCliSettings } from './OpenCodeCliSettings';

const RESTART_LABEL = 'Restart OpenCode';
const SHARED_SERVICE_COMMAND = 'opencode service restart';

const requestUrl = (input: Parameters<typeof fetch>[0]) =>
  new URL(input instanceof URL ? input.href : input instanceof Request ? input.url : String(input), 'http://localhost').pathname;

describe('OpenCodeCliSettings', () => {
  let dom: Window;
  let root: Root;
  let container: HTMLElement;
  let restoreFetch = () => {};
  const globals = new Map<string, PropertyDescriptor | undefined>();

  beforeEach(async () => {
    dom = new Window({ url: 'http://localhost/' });
    const values = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      HTMLElement: dom.HTMLElement,
      HTMLInputElement: dom.HTMLInputElement,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      PointerEvent: dom.PointerEvent,
      Element: dom.Element,
      Node: dom.Node,
      DocumentFragment: dom.DocumentFragment,
      MutationObserver: dom.MutationObserver,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [key, value] of Object.entries(values)) {
      globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    }
    container = document.createElement('div');
    document.body.appendChild(container);
    // React decides at import time whether it can read typing, so it loads after
    // the window exists.
    const { createRoot } = await import('react-dom/client');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    restoreFetch();
    restoreFetch = () => {};
    invalidateSettingsCache();
    dom.close();
    for (const [key, desc] of globals) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
    globals.clear();
  });

  const mockServer = (opencodeBinarySource: string) => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (requestUrl(input) === '/api/config/settings') {
        return Response.json({ opencodeBinary: '', useGlobalOpenCodeService: true });
      }
      if (requestUrl(input) === '/health') return Response.json({ opencodeBinarySource });
      return new Response(null, { status: 404 });
    });
    return () => fetchSpy.mockRestore();
  };

  const render = async (opencodeBinarySource: string) => {
    restoreFetch = mockServer(opencodeBinarySource);
    await loadDesktopSettings();
    await act(async () => {
      root.render(
        <I18nProvider>
          <OpenCodeCliSettings />
        </I18nProvider>,
      );
    });
    await settle();
  };

  const settle = async () => {
    for (let i = 0; i < 6; i += 1) {
      await act(async () => {
        await Promise.resolve();
      });
    }
  };

  const findRestartButton = () =>
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes(RESTART_LABEL));

  test('disables Restart and names the command on a shared service connection', async () => {
    await render('shared-service');

    const restartButton = findRestartButton();
    expect(restartButton).toBeTruthy();
    expect(restartButton?.hasAttribute('disabled')).toBe(true);
    expect(container.textContent).toContain(SHARED_SERVICE_COMMAND);
  });

  test('enables Restart when another client moves the server to managed mode', async () => {
    await render('shared-service');
    restoreFetch();
    restoreFetch = mockServer('bundled');

    const activeStatuses = spyOn(opencodeClient, 'getActiveSessionStatuses').mockResolvedValue(null);
    const childStores = new ChildStoreManager();
    await act(async () => handleEvent('global', { type: 'server.connected', properties: {} }, childStores, createEventRoutingIndex(), getRuntimeKey()));
    await settle();
    childStores.disposeAll();
    activeStatuses.mockRestore();

    expect(findRestartButton()?.hasAttribute('disabled')).toBe(false);
    expect(container.textContent).not.toContain(SHARED_SERVICE_COMMAND);
  });

  for (const [mode, source] of [['managed mode', 'bundled'], ['an OPENCODE_HOST connection', 'external']]) {
    test(`keeps Restart enabled in ${mode} while the shared-service setting is saved on`, async () => {
      await render(source);

      expect(container.querySelector('[role="switch"][aria-checked="true"]')).toBeTruthy();
      const restartButton = findRestartButton();
      expect(restartButton).toBeTruthy();
      expect(restartButton?.hasAttribute('disabled')).toBe(false);
      expect(container.textContent).not.toContain(SHARED_SERVICE_COMMAND);
    });
  }

  type Reply = { status?: number; body?: unknown };
  type ServerScript = { settings?: (body: SettingsUpdatePayload) => Reply; reload?: () => Reply | Promise<Reply> };

  const renderEditable = async (script: ServerScript = {}) => {
    const saves: SettingsUpdatePayload[] = [];
    const reloads: string[] = [];
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = requestUrl(input);
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
      if (path === '/api/config/settings') {
        if (method === 'GET') return Response.json({ opencodeBinary: '/old/opencode', useGlobalOpenCodeService: false });
        const body: SettingsUpdatePayload = JSON.parse(String(init?.body ?? (input instanceof Request ? await input.text() : '{}')));
        saves.push(body);
        onRequest();
        const reply = script.settings?.(body) ?? {};
        return Response.json(reply.body ?? body, { status: reply.status ?? 200 });
      }
      if (path === '/api/config/reload') {
        reloads.push(path);
        onRequest();
        const reply = await (script.reload?.() ?? {});
        return Response.json(reply.body ?? {}, { status: reply.status ?? 200 });
      }
      if (path === '/health') return Response.json({ opencodeBinarySource: 'bundled' });
      return new Response(null, { status: 404 });
    });
    const quiet = spyOn(console, 'error').mockImplementation(() => {});
    restoreFetch = () => {
      fetchSpy.mockRestore();
      quiet.mockRestore();
    };
    await loadDesktopSettings();
    await act(async () => {
      root.render(<I18nProvider><OpenCodeCliSettings /></I18nProvider>);
    });
    await settle();
    return { saves, reloads };
  };

  let onRequest = () => {};

  const waitUntil = async (done: () => boolean) => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: false, configurable: true, writable: true });
    let check = () => {};
    const reached = new Promise<void>((resolve) => {
      check = () => {
        if (done()) resolve();
      };
    });
    const observer = new MutationObserver(() => check());
    observer.observe(container, { subtree: true, childList: true, attributes: true, characterData: true });
    onRequest = check;
    check();
    await reached;
    onRequest = () => {};
    observer.disconnect();
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true, writable: true });
    await settle();
    expect(done()).toBe(true);
  };

  const pathInput = () => container.querySelector<HTMLInputElement>('input[data-slot="input"]')!;
  const button = (label: string) =>
    Array.from(container.querySelectorAll('button')).find((node) => node.textContent?.includes(label))!;
  const pathActions = () => container.querySelector('[data-path-actions]')?.getAttribute('data-path-actions');
  const toggle = (label: string) => container.querySelector<HTMLElement>(`[role="switch"][aria-label="${label}"]`)!;
  const press = async (node: HTMLElement) => {
    await act(async () => {
      node.click();
    });
  };
  const type = async (text: string) => {
    await act(async () => {
      const input = pathInput();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  test('offers Save only for a changed path, and Cancel brings the saved one back', async () => {
    const { saves, reloads } = await renderEditable();
    expect(pathActions()).toBe('hidden');
    expect(button('Save + reload').disabled).toBe(true);

    await type('/new/opencode');
    expect(pathActions()).toBe('shown');
    expect(button('Save + reload').disabled).toBe(false);

    await press(button('Cancel'));
    expect(pathInput().value).toBe('/old/opencode');
    expect(pathActions()).toBe('hidden');

    await type(' "/old/opencode" ');
    expect(pathActions()).toBe('hidden');
    expect(saves).toEqual([]);
    expect(reloads).toEqual([]);
  });

  test('keeps the edit and skips the reload when the path could not be saved', async () => {
    const { saves, reloads } = await renderEditable({ settings: () => ({ status: 500, body: { error: 'disk full' } }) });
    await type('/new/opencode');
    await press(button('Save + reload'));
    await waitUntil(() => saves.length > 0 && !button('Save + reload').disabled);

    expect(reloads).toEqual([]);
    expect(pathInput().value).toBe('/new/opencode');
    expect(pathActions()).toBe('shown');
  });

  test('marks only the pressed control busy and treats a saved path as saved when OpenCode must be restarted by hand', async () => {
    let finishReload = (_reply: Reply) => {};
    const { saves, reloads } = await renderEditable({
      reload: () => new Promise<Reply>((resolve) => { finishReload = resolve; }),
    });
    await type('/new/opencode');
    await press(button('Save + reload'));
    await waitUntil(() => reloads.length === 1);

    expect(saves[0]?.opencodeBinary).toBe('/new/opencode');
    expect(button('Save + reload').getAttribute('aria-busy')).toBe('true');
    expect(button('Save + reload').textContent).toBe('Save + reload');
    expect(findRestartButton()?.getAttribute('aria-busy')).toBe('false');
    expect(findRestartButton()?.disabled).toBe(true);
    expect(container.querySelectorAll('[data-spinner]')).toHaveLength(1);

    finishReload({ body: { requiresManualRestart: true } });
    await waitUntil(() => pathActions() === 'hidden');
    expect(pathInput().value).toBe('/new/opencode');
    expect(findRestartButton()?.disabled).toBe(false);
  });

  for (const [outcome, status, focused] of [['the field after a save', 200, 'field'], ['Save after a failure', 500, 'save']] as const) {
    test(`a save from the keyboard returns focus to ${outcome}`, async () => {
      const { saves } = await renderEditable({ settings: (body) => ({ status, body }), reload: () => ({ body: { requiresManualRestart: true } }) });
      await type('/new/opencode');
      const save = button('Save + reload');
      save.focus();
      await press(save);
      await waitUntil(() => saves.length > 0 && !pathInput().disabled);
      expect(document.activeElement === (focused === 'field' ? pathInput() : save)).toBe(true);
    });
  }

  test('a save from the pointer leaves focus alone', async () => {
    const { saves } = await renderEditable({ reload: () => ({ body: { requiresManualRestart: true } }) });
    await type('/new/opencode');
    await act(async () => {
      button('Save + reload').dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    await waitUntil(() => saves.length > 0 && !pathInput().disabled);
    expect(document.activeElement === pathInput()).toBe(false);
  });

  test('turns the notifications switch back when the choice was not saved', async () => {
    const before = useUIStore.getState().showOpenCodeUpdateNotifications;
    useUIStore.setState({ showOpenCodeUpdateNotifications: true });
    const { saves, reloads } = await renderEditable({ settings: () => ({ status: 500, body: { error: 'disk full' } }) });
    const notifications = () => toggle('Show OpenCode update notifications');

    await press(notifications());
    expect(notifications().getAttribute('aria-checked')).toBe('false');
    await waitUntil(() => saves.length > 0 && notifications().getAttribute('aria-checked') === 'true');
    expect(reloads).toEqual([]);
    useUIStore.setState({ showOpenCodeUpdateNotifications: before });
  });

  test('applies the shared service switch at once and restores it when OpenCode cannot switch', async () => {
    const { saves, reloads } = await renderEditable({ reload: () => ({ body: { requiresManualRestart: true, message: 'external' } }) });
    const shared = () => container.querySelector<HTMLElement>('[data-settings-item="sessions.opencode-shared-service"] [role="switch"]')!;

    await press(shared());
    expect(shared().getAttribute('aria-checked')).toBe('true');
    expect(shared().getAttribute('aria-busy')).toBe('true');
    await waitUntil(() => shared().getAttribute('aria-busy') === null);

    expect(reloads).toHaveLength(1);
    expect(saves.map((body) => body.useGlobalOpenCodeService)).toEqual([true, false]);
    expect(shared().getAttribute('aria-checked')).toBe('false');
  });

  test('keeps an administrator path read-only with no way to save or browse', async () => {
    useEnterprisePolicyStore.setState({ opencodeBinary: '/managed/opencode' });
    try {
      await renderEditable();
      expect(pathInput().value).toBe('/managed/opencode');
      expect(pathInput().disabled).toBe(true);
      expect(pathActions()).toBeUndefined();
      expect(findRestartButton()?.disabled).toBe(false);
    } finally {
      await act(async () => useEnterprisePolicyStore.setState({ opencodeBinary: null }));
    }
  });
});
