import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';

import { I18nProvider } from '@/lib/i18n';
import { useI18nStore } from '@/lib/i18n/store';
import type { MessageSearchServerStatus } from '@/lib/messageSearch';
import { useUIStore } from '@/stores/useUIStore';

type MessageSearchSettingsModule = typeof import('./MessageSearchSettings');

let MessageSearchSettings: MessageSearchSettingsModule['MessageSearchSettings'];
let createRoot: typeof import('react-dom/client').createRoot;

const loadComponentAfterDom = async () => {
  ({ createRoot } = await import('react-dom/client'));
  ({ MessageSearchSettings } = await import('./MessageSearchSettings'));
};

describe('MessageSearchSettings status counts', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;
  let initialUIState: ReturnType<typeof useUIStore.getState>;
  let initialI18nState: ReturnType<typeof useI18nStore.getState>;
  let nextStatus: MessageSearchServerStatus;

  const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'CustomEvent', 'ResizeObserver', 'localStorage', 'sessionStorage', 'navigator', 'IS_REACT_ACT_ENVIRONMENT', 'fetch', 'requestAnimationFrame', 'cancelAnimationFrame', 'MutationObserver'];

  beforeEach(async () => {
    windowInstance = new Window();
    initialUIState = useUIStore.getState();
    initialI18nState = useI18nStore.getState();
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      Event: windowInstance.Event,
      CustomEvent: windowInstance.CustomEvent,
      ResizeObserver: windowInstance.ResizeObserver,
      localStorage: windowInstance.localStorage,
      sessionStorage: windowInstance.sessionStorage,
      navigator: windowInstance.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
      requestAnimationFrame: windowInstance.requestAnimationFrame.bind(windowInstance),
      cancelAnimationFrame: windowInstance.cancelAnimationFrame.bind(windowInstance),
      MutationObserver: windowInstance.MutationObserver,
      fetch: async (input: RequestInfo | URL) => {
        const url = input instanceof URL ? input.href : input instanceof Request ? input.url : String(input);
        if (url.includes('/api/openchamber/message-search')) {
          return new Response(JSON.stringify(nextStatus), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({}), { status: 404, headers: { 'content-type': 'application/json' } });
      },
    });
    host = document.createElement('div');
    document.body.append(host);
    useUIStore.setState({ messageSearchEnabled: true });
    await loadComponentAfterDom();
    root = createRoot(host);
  });

  afterEach(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      host.remove();
      useUIStore.setState(initialUIState);
      useI18nStore.setState(initialI18nState);
      windowInstance.close();
      for (const [name, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  const renderSection = async (): Promise<string> => {
    await act(async () => {
      root.render(
        <I18nProvider>
          <MessageSearchSettings />
        </I18nProvider>,
      );
    });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await act(async () => {});
      const text = host.textContent ?? '';
      if (text.includes('Conversations indexed:') || text.includes('Indexing conversations:')) return text;
    }
    return host.textContent ?? '';
  };

  test('groups the session and message counts in the ready line', async () => {
    nextStatus = {
      state: 'on',
      sizeBytes: 129_000_000,
      index: {
        backfill: { state: 'done', done: 60_362, total: 60_362 },
        sessions: 1_234,
        messages: 60_362,
        lifecycleComplete: true,
      },
    };

    const text = await renderSection();

    expect(text).toContain('Conversations indexed: 1,234, messages: 60,362.');
    expect(text).not.toContain('60362');
  });

  test('groups the progress counts in the indexing line', async () => {
    nextStatus = {
      state: 'on',
      sizeBytes: 129_000_000,
      index: {
        backfill: { state: 'running', done: 12_345, total: 60_362 },
        sessions: 361,
        messages: 60_362,
        lifecycleComplete: true,
      },
    };

    const text = await renderSection();

    expect(text).toContain('Indexing conversations: 12,345 of 60,362.');
    expect(text).not.toContain('60362');
  });

  test('a rebuilt index keeps reporting until it is full again', async () => {
    const indexed = (state: 'idle' | 'running' | 'done', sessions: number): MessageSearchServerStatus => ({
      state: 'on', sizeBytes: 1_000_000,
      index: { backfill: { state, done: sessions, total: 9 }, sessions, messages: sessions, lifecycleComplete: true },
    });
    nextStatus = indexed('done', 9);
    expect(await renderSection()).toContain('Conversations indexed: 9');

    jest.useFakeTimers();
    const pass = (ms: number) => act(async () => {
      jest.advanceTimersByTime(ms);
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    });
    try {
      nextStatus = indexed('idle', 0);
      const rebuild = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Rebuild index');
      await act(async () => rebuild?.click());
      await pass(0);
      nextStatus = indexed('running', 4);
      await pass(2_000);
      expect(host.textContent).toContain('Indexing conversations: 4 of 9');
      nextStatus = indexed('done', 9);
      await pass(2_000);
      expect(host.textContent).toContain('Conversations indexed: 9');
    } finally {
      jest.useRealTimers();
    }
  });
});
