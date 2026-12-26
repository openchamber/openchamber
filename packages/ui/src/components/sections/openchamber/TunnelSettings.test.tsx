import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { toast } from '@/components/ui';
import { I18nProvider } from '@/lib/i18n';
import { invalidateSettingsCache } from '@/lib/persistence';
import { TunnelSettings } from './TunnelSettings';

const SAVED_TUNNEL = { id: 'preset-1', name: 'staging-box', hostname: 'oc-staging.example.test' };
const EMPTY_LIST_TEXT = 'No managed remote tunnels saved yet';

type StatusFailure = 'none' | 'network' | 'http';

const requestUrl = (input: Parameters<typeof fetch>[0]) =>
  new URL(input instanceof URL ? input.href : input instanceof Request ? input.url : String(input), 'http://localhost').pathname;

describe('TunnelSettings after a failed load', () => {
  let dom: Window;
  let root: Root;
  let container: HTMLElement;
  let restoreFetch = () => {};
  let statusFailure: StatusFailure;
  let runningQuickTunnel: boolean;
  let savedMode: string;
  let settingsWrites: string[];
  let settingsWriteFails: boolean;
  let statusGate: Promise<void> | null;
  const globals = new Map<string, PropertyDescriptor | undefined>();

  beforeEach(() => {
    jest.useFakeTimers();
    dom = new Window({ url: 'http://localhost/' });
    const values = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      localStorage: dom.localStorage,
      HTMLElement: dom.HTMLElement,
      Element: dom.Element,
      Node: dom.Node,
      DocumentFragment: dom.DocumentFragment,
      MutationObserver: dom.MutationObserver,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [key, value] of Object.entries(values)) {
      globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    }
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    statusFailure = 'none';
    runningQuickTunnel = false;
    savedMode = 'managed-remote';
    settingsWrites = [];
    settingsWriteFails = false;
    statusGate = null;
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = requestUrl(input);
      if (path === '/api/config/settings') {
        if (init?.method === 'PUT') {
          const body = String(init.body);
          settingsWrites.push(body);
          if (settingsWriteFails) return Response.json({ error: 'boom' }, { status: 500 });
          savedMode = /"tunnelMode":"([^"]+)"/.exec(body)?.[1] ?? savedMode;
        }
        return Response.json({ tunnelMode: savedMode });
      }
      if (path === '/api/openchamber/tunnel/status') {
        if (statusGate) await statusGate;
        if (statusFailure === 'network') throw new TypeError('Failed to fetch');
        if (statusFailure === 'http') return Response.json({ error: 'boom' }, { status: 500 });
        if (runningQuickTunnel) {
          return Response.json({
            active: true,
            url: 'https://quick.example.test',
            mode: 'quick',
            activeTunnelMode: 'quick',
            managedRemoteTunnelPresets: [SAVED_TUNNEL],
          });
        }
        return Response.json({ active: false, mode: savedMode, managedRemoteTunnelPresets: [SAVED_TUNNEL] });
      }
      if (path === '/api/openchamber/tunnel/check') return Response.json({ available: true });
      if (path === '/api/openchamber/tunnel/providers') return Response.json({ providers: [] });
      return new Response(null, { status: 404 });
    });
    restoreFetch = () => fetchSpy.mockRestore();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    restoreFetch();
    jest.useRealTimers();
    invalidateSettingsCache();
    dom.close();
    for (const [key, desc] of globals) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
    globals.clear();
  });

  const settle = async () => {
    for (let step = 0; step < 20; step += 1) {
      await act(async () => {
        jest.advanceTimersByTime(50);
        for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
      });
    }
  };

  const render = async () => {
    await act(async () => {
      root.render(
        <I18nProvider>
          <TunnelSettings />
        </I18nProvider>,
      );
    });
    await settle();
  };

  const findButton = (label: string) =>
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.trim() === label);

  const pickType = async (label: string) => {
    await act(async () => {
      findButton(label)?.click();
    });
    await settle();
  };

  for (const failure of ['network', 'http'] as const) {
    test(`picking a type after a ${failure} failure saves only the type and loads the saved tunnels`, async () => {
      statusFailure = failure;
      await render();
      statusFailure = 'none';

      await pickType('Managed remote');

      expect(settingsWrites.some((body) => body.includes('managedRemoteTunnelPresets'))).toBe(false);
      expect(container.textContent).toContain(SAVED_TUNNEL.name);
    });
  }

  test('keeps the saved type selected when the recovery read reports a running Quick tunnel', async () => {
    runningQuickTunnel = true;
    savedMode = 'quick';
    statusFailure = 'network';
    await render();
    statusFailure = 'none';

    await pickType('Managed remote');

    expect(findButton('Managed remote')?.getAttribute('aria-pressed')).toBe('true');
    expect(findButton('Quick')?.getAttribute('aria-pressed')).toBe('false');
    expect(container.textContent).toContain(SAVED_TUNNEL.name);
    expect(settingsWrites).toEqual(['{"tunnelMode":"managed-remote"}']);
  });

  test('keeps the server type selected when saving the picked type fails', async () => {
    savedMode = 'quick';
    statusFailure = 'network';
    await render();
    statusFailure = 'none';
    settingsWriteFails = true;

    await pickType('Managed remote');

    expect(settingsWrites).toEqual(['{"tunnelMode":"managed-remote"}']);
    expect(findButton('Quick')?.getAttribute('aria-pressed')).toBe('true');
    expect(findButton('Managed remote')?.getAttribute('aria-pressed')).toBe('false');
  });

  test('Retry after a failed load reads again and starts nothing', async () => {
    statusFailure = 'network';
    await render();
    statusFailure = 'none';

    await act(async () => {
      findButton('Retry')?.click();
    });
    await settle();

    expect(container.textContent).toContain(SAVED_TUNNEL.name);
    expect(container.textContent).not.toContain('Failed to start tunnel');
    expect(findButton('Retry')).toBeUndefined();
  });

  test('Retry after a failed stop stops the tunnel', async () => {
    runningQuickTunnel = true;
    savedMode = 'quick';
    await render();
    statusFailure = 'network';
    await act(async () => {
      findButton('Stop tunnel')?.click();
    });
    await settle();
    expect(container.textContent).toContain('Failed to stop tunnel');
    statusFailure = 'none';

    await act(async () => {
      findButton('Retry')?.click();
    });
    await settle();

    expect(container.textContent).not.toContain('Failed to start tunnel');
    expect(findButton('Retry')).toBeUndefined();
    expect(findButton('Start tunnel')).toBeDefined();
  });

  test('keeps Start off until the recovery read lands', async () => {
    savedMode = 'managed-local';
    statusFailure = 'network';
    await render();
    statusFailure = 'none';
    let releaseStatus = () => {};
    statusGate = new Promise((resolve) => {
      releaseStatus = resolve;
    });

    await pickType('Quick');

    expect(findButton('Start tunnel')?.disabled).toBe(true);

    statusGate = null;
    releaseStatus();
    await settle();

    expect(findButton('Start tunnel')?.disabled).toBe(false);
  });

  test('does not report a tunnel as removed when the write fails', async () => {
    const success = spyOn(toast, 'success').mockImplementation(() => 'toast');
    const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
    try {
      await render();
      settingsWriteFails = true;

      await act(async () => {
        container.querySelector<HTMLButtonElement>(`button[aria-label="Remove ${SAVED_TUNNEL.name}"]`)?.click();
      });
      await settle();

      expect(settingsWrites).toHaveLength(1);
      expect(error.mock.calls.map(([message]) => message)).toEqual(['Failed to save tunnel settings']);
      expect(success).not.toHaveBeenCalled();
    } finally {
      success.mockRestore();
      error.mockRestore();
    }
  });

  test('saves a changed type without the tunnel list', async () => {
    await render();

    await pickType('Managed local');

    expect(settingsWrites).toEqual(['{"tunnelMode":"managed-local"}']);
  });

  test('keeps a space while a config path is typed and trims the saved path', async () => {
    savedMode = 'managed-local';
    await render();
    const field = container.querySelector<HTMLInputElement>('input[placeholder="Using default cloudflared config"]');
    if (!field) throw new Error('Configuration path input missing');
    // SAFETY: React keeps the props it rendered the input with under this key.
    const handlers = () => Object.entries(field).find(([key]) => key.startsWith('__reactProps'))?.[1] as {
      onChange: (event: { target: { value: string } }) => void;
      onBlur: () => void;
    };

    await act(async () => handlers().onChange({ target: { value: '/my ' } }));
    expect(field.value).toBe('/my ');

    await act(async () => handlers().onChange({ target: { value: '/my dir/x.yml ' } }));
    await act(async () => handlers().onBlur());
    await settle();

    expect(settingsWrites).toEqual(['{"managedLocalTunnelConfigPath":"/my dir/x.yml"}']);
    expect(field.value).toBe('/my dir/x.yml');
  });

  test('does not offer to edit a tunnel list it never loaded', async () => {
    statusFailure = 'network';
    await render();

    await pickType('Managed remote');

    expect(container.textContent).not.toContain(EMPTY_LIST_TEXT);
    expect(findButton('Create')).toBeUndefined();
    expect(container.textContent).toContain('Failed to check tunnel availability');
  });
});
