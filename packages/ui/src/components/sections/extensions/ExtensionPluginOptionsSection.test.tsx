import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { GuestOpenCodePluginOptionsUpdate, OpenCodePluginOptionsObject } from '@openchamber/sdk';
import { openCodePluginOptionsSetPayloadSchema } from '@openchamber/sdk/schemas';

import type { InstalledGuest, OpenCodePluginDeliveryState } from '@/lib/guests/types';

const guestWithOptions: InstalledGuest = {
  id: 'teapot-tools',
  name: 'Teapot Tools',
  icon: 'cup',
  source: 'path',
  path: '/pkg/teapot',
  enabled: true,
  version: '1.0.0',
  opencodePlugin: true,
  opencodePluginOptions: [
    { id: 'endpoint', label: 'Endpoint', type: 'string', default: 'https://default.example.com', description: 'API base URL' },
    { id: 'apiKey', label: 'API key', type: 'string', secret: true },
    { id: 'maxRetries', label: 'Max retries', type: 'number', min: 0, max: 10, step: 1, default: 3 },
    { id: 'verbose', label: 'Verbose logs', type: 'boolean', default: false },
    {
      id: 'tone',
      label: 'Tone',
      type: 'select',
      default: 'concise',
      choices: [
        { value: 'concise', label: 'Concise' },
        { value: 'detailed', label: 'Detailed' },
      ],
    },
  ],
  capabilities: { requested: ['opencodePlugin'], granted: ['opencodePlugin'] },
};

describe('ExtensionPluginOptionsSection', () => {
  let dom: Window;
  let root: Root | undefined;
  let container: HTMLElement;
  let serverOptions: OpenCodePluginOptionsObject;
  let serverSecretsSet: string[];
  let serverDelivery: OpenCodePluginDeliveryState;
  let secretStorage: string | undefined;
  let unreadableSecrets: string[];
  let putBodies: GuestOpenCodePluginOptionsUpdate[];
  let optionReads: number;
  let restoreFetch = () => {};
  const globals = new Map<string, PropertyDescriptor | undefined>();

  beforeEach(() => {
    jest.useFakeTimers();
    dom = new Window({ url: 'http://localhost/' });
    const values = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      HTMLElement: dom.HTMLElement,
      HTMLInputElement: dom.HTMLInputElement,
      Element: dom.Element,
      Node: dom.Node,
      DocumentFragment: dom.DocumentFragment,
      MutationObserver: dom.MutationObserver,
      ResizeObserver: dom.ResizeObserver,
      MouseEvent: dom.MouseEvent,
      KeyboardEvent: dom.KeyboardEvent,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      getComputedStyle: dom.getComputedStyle.bind(dom),
      requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
      cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
      localStorage: dom.localStorage,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [key, value] of Object.entries(values)) {
      globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    serverOptions = Object.assign({}, { endpoint: 'https://default.example.com', maxRetries: 3, verbose: false, tone: 'concise' });
    serverSecretsSet = ['apiKey'];
    serverDelivery = 'file';
    secretStorage = 'system';
    unreadableSecrets = [];
    putBodies = [];
    optionReads = 0;

    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const pathname = new URL(url, 'http://localhost').pathname;
      if (pathname === '/api/guests/teapot-tools/opencode-plugin/options') {
        if (init?.method === 'PUT') {
          const parsed = openCodePluginOptionsSetPayloadSchema.parse(JSON.parse(String(init.body ?? '{}')));
          putBodies.push(parsed);
          for (const key of parsed.unset ?? []) {
            delete serverOptions[key];
            serverSecretsSet = serverSecretsSet.filter((entry) => entry !== key);
          }
          for (const [key, value] of Object.entries(parsed.options ?? {})) {
            if (key === 'apiKey') {
              if (value !== null && Object(value) !== value && String(value) === value && value.length > 0 && !serverSecretsSet.includes('apiKey')) {
                serverSecretsSet = [...serverSecretsSet, 'apiKey'];
              }
            } else {
              serverOptions[key] = value;
            }
          }
          return Response.json({
            options: serverOptions,
            secretsSet: serverSecretsSet,
            applied: serverDelivery === 'file',
            secretStorage,
            delivery: serverDelivery,
          });
        }
        optionReads += 1;
        return Response.json({
          unreadableSecrets,
          options: serverOptions,
          secretsSet: serverSecretsSet,
          secretStorage,
          delivery: serverDelivery,
        });
      }
      return Response.json({});
    });
    restoreFetch = () => fetchSpy.mockRestore();

    container = document.createElement('div');
    document.body.append(container);
  });

  afterEach(async () => {
    const mountedRoot = root;
    if (mountedRoot) {
      await act(async () => { mountedRoot.unmount(); });
      root = undefined;
    }
    await act(async () => { jest.advanceTimersByTime(0); });
    restoreFetch();
    jest.useRealTimers();
    await dom.happyDOM.close();
    for (const [key, value] of globals) {
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    }
    globals.clear();
  });

  const renderSection = async (delivery: OpenCodePluginDeliveryState | null = 'file') => {
    const { createRoot } = await import('react-dom/client');
    const { TooltipProvider } = await import('@/components/ui/tooltip');
    const { I18nProvider } = await import('@/lib/i18n');
    const { ExtensionPluginOptionsSection } = await import('./ExtensionPluginOptionsSection');
    const mountedRoot = createRoot(container);
    root = mountedRoot;
    await act(async () => {
      mountedRoot.render(
        <I18nProvider>
          <TooltipProvider>
            <ExtensionPluginOptionsSection guest={guestWithOptions} disabled={false} pluginDelivery={delivery} />
          </TooltipProvider>
        </I18nProvider>,
      );
    });
    await act(async () => { jest.advanceTimersByTime(0); });
  };

  const setInputValue = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  test('renders declared controls, saves text/secret/boolean updates, clears secret, and reflects SSE refreshes', async () => {
    await renderSection('file');
    expect(container.textContent).toContain('Plugin options');
    expect(container.textContent).toContain('across restarts');
    expect(container.textContent).not.toContain('next time OpenCode starts');

    const endpointInput = container.querySelector<HTMLInputElement>('input[aria-label="Endpoint"]');
    expect(endpointInput?.value).toBe('https://default.example.com');

    const secretInput = container.querySelector<HTMLInputElement>('input[aria-label="API key"]');
    expect(secretInput?.type).toBe('password');
    expect(secretInput?.value).toBe('');
    expect(secretInput?.placeholder).toBe('Saved. Enter a new value to replace.');

    const clearSecretButton = container.querySelector<HTMLButtonElement>('button[aria-label="Clear API key"]');
    expect(clearSecretButton).not.toBeNull();
    await act(async () => { clearSecretButton?.click(); });
    expect(putBodies.at(-1)).toEqual({ unset: ['apiKey'] });
    expect(container.querySelector('button[aria-label="Clear API key"]')).toBeNull();

    await act(async () => {
      if (!secretInput) throw new Error('Missing secret input');
      setInputValue(secretInput, 'new-secret-99');
    });
    await act(async () => {
      secretInput?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(putBodies.at(-1)).toEqual({ options: { apiKey: 'new-secret-99' } });
    expect(secretInput?.value).toBe('');
    expect(container.querySelector('button[aria-label="Clear API key"]')).not.toBeNull();

    await act(async () => {
      if (!endpointInput) throw new Error('Missing endpoint input');
      setInputValue(endpointInput, 'https://live.example.com');
    });
    await act(async () => {
      endpointInput?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(putBodies.at(-1)).toEqual({ options: { endpoint: 'https://live.example.com' } });

    const checkboxButton = [...container.querySelectorAll<HTMLElement>('[role="button"]')].find((el) => el.textContent?.includes('Verbose logs'));
    expect(checkboxButton?.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { checkboxButton?.click(); });
    expect(putBodies.at(-1)).toEqual({ options: { verbose: true } });

    serverOptions.endpoint = 'https://from-service.example.com';
    const { dispatchToolViewEvent } = await import('@/lib/openchamberEvents');
    await act(async () => {
      dispatchToolViewEvent({ type: 'openchamber:guest-plugin-options-changed', properties: { guestId: 'teapot-tools' } });
    });
    await act(async () => { jest.advanceTimersByTime(0); });
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Endpoint"]')?.value).toBe('https://from-service.example.com');
  });

  test('does not accept secrets from an unconfirmed host and recovers from bootstrap without reopening', async () => {
    secretStorage = undefined;
    await renderSection();
    const field = container.querySelector<HTMLInputElement>('input[type=password]');
    expect(field?.disabled).toBe(true);
    expect(container.textContent).toContain('Update the server');
    secretStorage = 'starting';
    const { dispatchToolViewEvent } = await import('@/lib/openchamberEvents');
    await act(async () => {
      dispatchToolViewEvent({ type: 'openchamber:guest-plugin-options-changed', properties: { guestId: 'teapot-tools' } });
    });
    expect(field?.disabled).toBe(true);
    secretStorage = 'mounted';
    serverSecretsSet = [];
    unreadableSecrets = ['apiKey'];
    await act(async () => {
      dispatchToolViewEvent({ type: 'openchamber:guests-changed', properties: {} });
    });
    expect(field?.disabled).toBe(false);
    expect(field?.placeholder).not.toContain('Saved');
    expect(container.textContent).toContain('Cannot read this secret');
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Clear API key"]')?.disabled).toBe(false);
  });

  test('explains missing storage before typing and keeps ordinary fields and explicit clear available', async () => {
    secretStorage = 'unavailable';
    await renderSection();
    expect(container.textContent).toContain('OPENCHAMBER_PLUGIN_KEY_FILE');
    expect(container.querySelector<HTMLInputElement>('input[type=password]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Endpoint"]')?.disabled).toBe(false);
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Clear API key"]')?.disabled).toBe(false);
    const { dispatchToolViewEvent } = await import('@/lib/openchamberEvents');
    for (const [storage, message] of [['locked', 'Restore the original'], ['unsupported', 'bundled OpenCode'], ['mounted', 'encrypted across restarts']] as const) {
      secretStorage = storage;
      await act(async () => {
        dispatchToolViewEvent({ type: 'openchamber:guest-plugin-options-changed', properties: { guestId: 'teapot-tools' } });
      });
      expect(container.textContent).toContain(message);
      expect(container.querySelector<HTMLInputElement>('input[type=password]')?.disabled).toBe(storage !== 'mounted');
    }
  });

  test('shows the restart note, and renders and loads nothing for an external OpenCode, local or remote', async () => {
    serverDelivery = 'restart';
    await renderSection('restart');
    expect(container.textContent).toContain('Changes apply the next time OpenCode starts.');

    const externals: OpenCodePluginDeliveryState[] = ['none', 'remote'];
    for (const external of externals) {
      await act(async () => { root?.unmount(); });
      root = undefined;
      optionReads = 0;
      serverDelivery = external;
      await renderSection(external);
      expect(container.textContent).toBe('');
      expect(optionReads).toBe(0);
    }

    await act(async () => { root?.unmount(); });
    root = undefined;
    serverDelivery = 'none';
    await renderSection(null);
    expect(container.textContent).toBe('');
  });
});
