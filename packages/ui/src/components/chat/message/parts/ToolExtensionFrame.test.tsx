import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import {
  GUEST_BLOCK_HEIGHT_DEFAULT,
  GUEST_BLOCK_HEIGHT_MAX,
  GUEST_TOOL_PAYLOAD_MAX,
  type GuestMessage,
  type GuestToolCall,
  type HostMessage,
} from '@openchamber/sdk';
import { hostMessageSchema } from '@openchamber/sdk/schemas';

import { ChatColumnSessionContext } from '@/components/chat/chatColumnSession';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { resolveScrollRoot } from '@/hooks/useToolFrameVisibility';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { I18nProvider } from '@/lib/i18n';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { ToolInput } from '@/lib/opencode/model';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { SyncProvider } from '@/sync/sync-context';

import {
  TOOL_FRAME_KEEP_MARGIN,
  TOOL_FRAME_MOUNT_MARGIN,
  TOOL_HEIGHTS_STORAGE_KEY,
  ToolExtensionFrame,
} from './ToolExtensionFrame';
import { buildToolFrameCall } from './toolExtensionFrameModel';

await import('@/components/layout/PluginPane');

const flushUntil = async (ready: () => boolean) => {
  for (let tick = 0; tick < 10 && !ready(); tick += 1) {
    await act(async () => { await Promise.resolve(); });
  }
};

const envelope = { channel: 'openchamber.sdk', v: 1 } as const;
const runtimeKey = 'server:tool-frame-test';

const metricsGuest: InstalledGuest = {
  id: 'metrics-viewer',
  name: 'Metrics Viewer',
  icon: 'bar-chart-2',
  capabilities: { requested: ['toolFrames'], granted: ['toolFrames'] },
  tools: [{
    match: 'metrics_*',
    output: 'frame',
    frame: { entry: 'tool/index.html', height: 180 },
  }],
};

const sampleCall: GuestToolCall = {
  callId: 'call_metrics_1',
  tool: 'metrics_query',
  status: 'completed',
  input: { series: 'latency' },
  output: JSON.stringify({ p50: 12, p99: 48 }),
  metadata: { source: 'demo' },
  error: null,
};

type ObserverRecord = {
  root: Element | Document | null | undefined;
  rootMargin: string | undefined;
  target: Element | null;
  disconnected: boolean;
  trigger: (isIntersecting: boolean) => void;
};

const setupDom = () => {
  const dom = new Window({ url: 'http://localhost', settings: { disableIframePageLoading: true } });
  const guestWindow = new Window();
  const observers: ObserverRecord[] = [];
  class FakeIntersectionObserver implements IntersectionObserver {
    record: ObserverRecord;
    readonly root: Element | Document | null = null;
    readonly rootMargin = '';
    readonly scrollMargin = '';
    readonly thresholds: readonly number[] = [];
    constructor(
      callback: IntersectionObserverCallback,
      options?: IntersectionObserverInit,
    ) {
      this.record = {
        root: options?.root,
        rootMargin: options?.rootMargin,
        target: null,
        disconnected: false,
        trigger: (isIntersecting: boolean) => {
          if (this.record.disconnected || !this.record.target) return;
          const rect = this.record.target.getBoundingClientRect();
          const entry: IntersectionObserverEntry = {
            boundingClientRect: rect,
            intersectionRatio: isIntersecting ? 1 : 0,
            intersectionRect: rect,
            isIntersecting,
            rootBounds: null,
            target: this.record.target,
            time: 0,
          };
          callback([entry], this);
        },
      };
      observers.push(this.record);
    }
    observe(target: Element) { this.record.target = target; }
    unobserve() {}
    disconnect() { this.record.disconnected = true; }
    takeRecords(): IntersectionObserverEntry[] { return []; }
  }
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Node: dom.Node,
    CustomEvent: dom.CustomEvent,
    MessageEvent: dom.MessageEvent,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IntersectionObserver: FakeIntersectionObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const scrollParent = document.createElement('div');
  scrollParent.style.overflowY = 'auto';
  const container = document.createElement('div');
  scrollParent.appendChild(container);
  document.body.appendChild(scrollParent);
  const root = createRoot(container);
  const theme = getDefaultTheme(false);
  const themeContext: ThemeContextValue = {
    currentTheme: theme,
    availableThemes: [theme],
    customThemeIds: [],
    setTheme: () => {},
    customThemesLoading: false,
    reloadCustomThemes: async () => {},
    importTheme: async () => theme,
    deleteImportedTheme: async () => {},
    themeMode: 'light',
    setThemeMode: () => {},
    lightThemeId: theme.metadata.id,
    darkThemeId: theme.metadata.id,
    setLightThemePreference: () => {},
    setDarkThemePreference: () => {},
  };
  const messages: HostMessage[] = [];
  const postSpy = spyOn(guestWindow, 'postMessage').mockImplementation((data) => {
    messages.push(hostMessageSchema.parse(data));
  });
  const grantPaths: string[] = [];
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
    if (pathname.endsWith('/frame-grant')) {
      grantPaths.push(pathname);
      return Response.json({ grant: 'tool-grant-1', expiresAt: Date.now() + 60_000 });
    }
    if (pathname === '/auth/url-token') return Response.json({ token: 'tok', expiresAt: Date.now() + 60_000 });
    return Response.json({ data: [] });
  });
  const sdk = OpenCode.make({ baseUrl: 'http://localhost', fetch: async () => Response.json([]) });

  const render = async (node: React.ReactNode, directory: string | null = '/work/demo') => {
    await act(async () => {
      root.render(
        <I18nProvider>
          <ThemeSystemContext.Provider value={themeContext}>
            <SyncProvider sdk={sdk} directory={directory ?? ''}>
              <ChatColumnSessionContext.Provider value={{ sessionId: 'ses_demo', directory }}>
                {node}
              </ChatColumnSessionContext.Provider>
            </SyncProvider>
          </ThemeSystemContext.Provider>
        </I18nProvider>,
      );
    });
  };

  const dispose = async () => {
    await act(async () => { root.unmount(); });
    postSpy.mockRestore();
    fetchSpy.mockRestore();
    await dom.happyDOM.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  };

  return { container, scrollParent, guestWindow, observers, messages, grantPaths, render, dispose };
};

test('buildToolFrameCall classifies non-terminal, valid terminal, empty-output error, oversize, and circular calls', () => {
  const base = {
    sessionId: 'ses_1',
    messageId: 'msg_1',
    partId: 'prt_1',
    callId: 'call_1',
    tool: 'metrics_query',
    input: { range: '1h' },
    metadata: { ok: true },
  };

  expect(buildToolFrameCall({ ...base, status: 'pending', output: undefined, error: null })).toEqual({ kind: 'non-terminal' });
  expect(buildToolFrameCall({ ...base, status: 'running', output: 'partial', error: null })).toEqual({ kind: 'non-terminal' });

  const completed = buildToolFrameCall({ ...base, status: 'completed', output: '{"ok":true}', error: null });
  expect(completed.kind).toBe('ready');
  if (completed.kind === 'ready') {
    expect(completed.call).toEqual({
      callId: 'call_1',
      tool: 'metrics_query',
      status: 'completed',
      input: { range: '1h' },
      output: '{"ok":true}',
      metadata: { ok: true },
      error: null,
    });
  }

  const emptyError = buildToolFrameCall({ ...base, status: 'error', output: undefined, error: 'Backend timeout' });
  expect(emptyError.kind).toBe('ready');
  if (emptyError.kind === 'ready') {
    expect(emptyError.call.status).toBe('error');
    expect(emptyError.call.output).toBeNull();
    expect(emptyError.call.error).toBe('Backend timeout');
  }

  const overChars = 'x'.repeat(GUEST_TOOL_PAYLOAD_MAX + 1);
  expect(buildToolFrameCall({ ...base, status: 'completed', output: overChars, error: null })).toEqual({ kind: 'oversize' });

  const multibyteOver = 'é'.repeat(Math.floor(GUEST_TOOL_PAYLOAD_MAX / 2) + 50);
  expect(multibyteOver.length).toBeLessThan(GUEST_TOOL_PAYLOAD_MAX);
  expect(buildToolFrameCall({ ...base, status: 'completed', output: multibyteOver, error: null })).toEqual({ kind: 'oversize' });

  const circular: ToolInput = {};
  circular.self = circular;
  expect(buildToolFrameCall({
    ...base,
    status: 'completed',
    input: circular,
    output: 'ok',
    error: null,
  })).toEqual({ kind: 'oversize' });
});

test('ToolExtensionFrame checks toolFrames grant at runtime and renders fallback without mounting when denied', async () => {
  const { container, observers, grantPaths, render, dispose } = setupDom();
  try {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost', runtimeKey });
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useGuestsStore.getState().replaceCatalog([{
      ...metricsGuest,
      capabilities: { requested: ['toolFrames'], granted: [] },
    }], runtimeKey);

    await render(
      <ToolExtensionFrame
        guestId={metricsGuest.id}
        frame={{ entry: 'tool/index.html', height: 220 }}
        messageId="msg_denied"
        partId="prt_denied"
        callKey="key_denied"
        payload={sampleCall}
        fallback={<div data-fallback="">Fallback card</div>}
      />,
    );

    expect(container.querySelector('[data-fallback]')?.textContent).toBe('Fallback card');
    expect(container.querySelector('iframe')).toBeNull();
    expect(observers).toHaveLength(0);
    expect(grantPaths).toHaveLength(0);
  } finally {
    await dispose();
  }
});

test('ToolExtensionFrame uses asymmetric 200px/600px observer hysteresis, delivers ready.tool, and preserves resized height across unmount', async () => {
  const { container, scrollParent, guestWindow, observers, messages, render, dispose } = setupDom();
  try {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost', runtimeKey });
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useGuestsStore.getState().replaceCatalog([metricsGuest], runtimeKey);

    await render(
      <ToolExtensionFrame
        guestId={metricsGuest.id}
        frame={{ entry: 'tool/index.html', height: 180 }}
        messageId="msg_hysteresis"
        partId="prt_hysteresis"
        callKey="key_hysteresis"
        payload={sampleCall}
      />,
    );

    const wrapper = container.querySelector<HTMLElement>('.oc-box');
    expect(wrapper).not.toBeNull();
    expect(wrapper?.style.height).toBe('180px');
    expect(resolveScrollRoot(wrapper!)).toBe(scrollParent);
    expect(container.querySelector('iframe')).toBeNull();
    expect(observers).toHaveLength(1);
    expect(observers[0]?.root).toBe(scrollParent);
    expect(observers[0]?.rootMargin).toBe(TOOL_FRAME_MOUNT_MARGIN);

    await act(async () => { observers[0]?.trigger(true); });
    await flushUntil(() => container.querySelector('iframe') !== null);
    const iframe = container.querySelector('iframe');
    expect(iframe).not.toBeNull();
    expect(observers).toHaveLength(2);
    expect(observers[0]?.disconnected).toBe(true);
    expect(observers[1]?.rootMargin).toBe(TOOL_FRAME_KEEP_MARGIN);

    Object.defineProperty(iframe!, 'contentWindow', { configurable: true, value: guestWindow });
    const source = iframe!.contentWindow;
    const send = async (message: GuestMessage) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent('message', { source, data: message }));
      });
    };
    await send({ ...envelope, type: 'hello' });
    const readyMessage = messages.find((message) => message.type === 'ready');
    expect(readyMessage?.type).toBe('ready');
    if (readyMessage?.type === 'ready') {
      expect(readyMessage.payload.surface).toBe('tool');
      expect(readyMessage.payload.tool).toEqual(sampleCall);
    }

    await send({ ...envelope, id: 'resize-1', type: 'resize', payload: { height: 320 } });
    expect(wrapper?.style.height).toBe('320px');

    await send({ ...envelope, id: 'resize-2', type: 'resize', payload: { height: 2000 } });
    expect(wrapper?.style.height).toBe(`${GUEST_BLOCK_HEIGHT_MAX}px`);
    window.dispatchEvent(new window.Event('pagehide'));
    expect(getSafeStorage().getItem(TOOL_HEIGHTS_STORAGE_KEY)).toContain(String(GUEST_BLOCK_HEIGHT_MAX));

    await act(async () => { observers[1]?.trigger(false); });
    expect(container.querySelector('iframe')).toBeNull();
    expect(wrapper?.style.height).toBe(`${GUEST_BLOCK_HEIGHT_MAX}px`);
    expect(observers).toHaveLength(3);
    expect(observers[1]?.disconnected).toBe(true);
    expect(observers[2]?.rootMargin).toBe(TOOL_FRAME_MOUNT_MARGIN);

    await act(async () => { observers[2]?.trigger(true); });
    await flushUntil(() => container.querySelector('iframe') !== null);
    expect(container.querySelector('iframe')).not.toBeNull();
    expect(wrapper?.style.height).toBe(`${GUEST_BLOCK_HEIGHT_MAX}px`);
  } finally {
    await dispose();
  }
});

test('ToolExtensionFrame defaults reserved height to GUEST_BLOCK_HEIGHT_DEFAULT when omitted', async () => {
  const { container, render, dispose } = setupDom();
  try {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost', runtimeKey });
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useGuestsStore.getState().replaceCatalog([metricsGuest], runtimeKey);

    await render(
      <ToolExtensionFrame
        guestId={metricsGuest.id}
        frame={{ entry: 'tool/index.html' }}
        messageId="msg_default_h"
        partId="prt_default_h"
        callKey="key_default_h"
        payload={sampleCall}
      />,
    );

    const wrapper = container.querySelector<HTMLElement>('.oc-box');
    expect(wrapper?.style.height).toBe(`${GUEST_BLOCK_HEIGHT_DEFAULT}px`);
  } finally {
    await dispose();
  }
});
