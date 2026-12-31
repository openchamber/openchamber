import React, { act } from 'react';
import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import type { NotificationPayload } from '@/lib/api/types';
import {
  cancelGuestPageLeave,
  clearGuestPageDirty,
  confirmGuestPageLeave,
  setGuestPageDirty,
  useGuestPageDirtyStore,
} from '@/lib/guests/page-dirty';
import { useGuestsStore } from '@/lib/guests/store';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';
import { configureRuntimeUrlResolver } from '@/lib/runtime-url';
import { createWebNotificationsAPI } from '../../browser/src/api/notifications';

type CapturedToastAction = { label: string; onClick: () => void };
const infoToasts: Array<{ title: string; id?: string; description?: string; action?: CapturedToastAction }> = [];

mock.module('@/components/ui', () => ({
  toast: {
    info: (title: string, options?: { id?: string; description?: string; action?: CapturedToastAction }) => {
      infoToasts.push({ title, id: options?.id, description: options?.description, action: options?.action });
    },
  },
}));

class EventSourceFixture {
  static CLOSED = 2;
  static instances: EventSourceFixture[] = [];
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.instances.push(this); }
  close() { this.readyState = EventSourceFixture.CLOSED; }
  emit(properties: NotificationPayload | { title: number }) {
    this.onmessage?.({ data: JSON.stringify({ type: 'openchamber:notification', properties }) });
  }
}

// Real mounted hook and notification API, with only browser boundary fixtures.
test('shares one control stream, deduplicates main-stream delivery, and retires old runtimes', async () => {
  const dom = new Window({ url: 'http://notification.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const delivered: string[] = [];
  class NotificationFixture {
    static permission = 'granted';
    constructor(title: string) { delivered.push(title); }
  }
  const previousSettings = useUIStore.getState();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
    Event: dom.Event, CustomEvent: dom.CustomEvent,
    EventSource: EventSourceFixture, Notification: NotificationFixture,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  EventSourceFixture.instances = [];
  infoToasts.length = 0;
  const notifications = createWebNotificationsAPI();
  Object.defineProperty(window, '__OPENCHAMBER_RUNTIME_APIS__', { value: { notifications }, configurable: true });
  useUIStore.setState({ nativeNotificationsEnabled: true, notificationMode: 'always' });
  const { createRoot } = await import('react-dom/client');
  const { useWebNotificationStream } = await import('./useWebNotificationStream');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  function Probe({ enabled }: { enabled: boolean }) {
    useWebNotificationStream({ enabled });
    return null;
  }
  const unsubscribeControl = subscribeOpenchamberEvents(() => {});
  try {
    await act(async () => root.render(<Probe enabled={false} />));
    expect(EventSourceFixture.instances).toHaveLength(1);
    await act(async () => root.render(<Probe enabled />));
    expect(EventSourceFixture.instances).toHaveLength(1);
    const source = EventSourceFixture.instances[0];
    expect(source.url).toContain('/api/openchamber/events');
    const payload = { title: 'Done', body: 'Ready', sessionId: 'session-one', kind: 'complete', directory: '/repo' };
    await act(async () => {
      source.emit(payload);
      // The main event pipeline forwards these same identity fields to this API.
      await notifications.notifyAgentCompletion(payload);
    });
    expect(delivered).toEqual(['Done']);
    expect(infoToasts).toEqual([]);

    const pluginPayload = { title: 'Build done', body: 'Ready to review', kind: 'plugin', tag: 'plugin-build', requireHidden: true, showWhenFocused: true };
    await act(async () => source.emit(pluginPayload));
    expect(delivered).toEqual(['Done']);
    expect(infoToasts).toEqual([{ title: 'Build done', id: 'plugin-build', description: 'Ready to review' }]);

    source.emit({ title: 123 });
    expect(delivered).toEqual(['Done']);

    useUIStore.setState({ nativeNotificationsEnabled: false });
    await act(async () => source.emit({ ...payload, title: 'Disabled' }));
    expect(delivered).toEqual(['Done']);
    useUIStore.setState({ nativeNotificationsEnabled: true });

    // toastOnly on an answer to a shared page keeps the system notification
    // away; its toast comes from the control stream sync (control-stream-sync.ts).
    const answer = { title: 'Toast only', body: 'Picked B', kind: 'share-answer', tag: 'share-ses_1', sessionId: 'ses_1', directory: '/repo', requireHidden: true, toastOnly: true };
    await act(async () => source.emit(answer));
    expect(delivered).toEqual(['Done']);

    configureRuntimeUrlResolver({ apiBaseUrl: 'http://other-runtime.test', realtimeBaseUrl: 'http://other-runtime.test' });
    window.dispatchEvent(new CustomEvent('openchamber:runtime-endpoint-changed'));
    expect(source.readyState).toBe(EventSourceFixture.CLOSED);
    expect(EventSourceFixture.instances).toHaveLength(2);
    const next = EventSourceFixture.instances[1];
    expect(next.url).toContain('other-runtime.test');
    await act(async () => {
      source.emit({ ...payload, title: 'Stale' });
      next.emit({ ...payload, title: 'New runtime' });
    });
    expect(delivered).toEqual(['Done', 'New runtime']);

    // Focused extension toast Open action guards leaving an active dirty full-screen page.
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useGuestsStore.getState().replaceCatalog([
      { id: 'dirty-page', name: 'Dirty Page', icon: 'notification-3', enabled: true, pageEntry: 'page/index.html', capabilities: { requested: ['notify'], granted: ['notify'] } },
      { id: 'other-ext', name: 'Other Ext', icon: 'notification-3', enabled: true, pageEntry: 'page/index.html', capabilities: { requested: ['notify'], granted: ['notify'] } },
    ], runtimeKey);
    const dirtyToken = Symbol('web-toast-dirty');
    useUIStore.setState({ openGuestPageId: 'dirty-page' });
    setGuestPageDirty(dirtyToken, { guestId: 'dirty-page', runtimeKey, dirty: true });
    const waitForPendingLeave = () => new Promise<void>((resolve) => {
      if (useGuestPageDirtyStore.getState().pendingLeave) { resolve(); return; }
      const unsub = useGuestPageDirtyStore.subscribe((state) => {
        if (state.pendingLeave) { unsub(); resolve(); }
      });
    });
    try {
      await act(async () => next.emit({
        title: 'Other Ext: Alert',
        body: 'Needs review',
        tag: 'plugin-ext-toast-guard',
        kind: 'plugin',
        guestId: 'other-ext',
        showWhenFocused: true,
      }));
      const openAction = infoToasts.at(-1)?.action;
      expect(openAction?.label).toBe('Open');
      if (!openAction) throw new Error('expected Open action on extension toast');

      await act(async () => {
        openAction.onClick();
        await waitForPendingLeave();
      });
      expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
      await act(async () => { cancelGuestPageLeave(); await Promise.resolve(); });
      expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');

      await act(async () => {
        openAction.onClick();
        await waitForPendingLeave();
      });
      await act(async () => { confirmGuestPageLeave(); await Promise.resolve(); await Promise.resolve(); });
      expect(useUIStore.getState().openGuestPageId).toBe('other-ext');
    } finally {
      clearGuestPageDirty(dirtyToken);
      cancelGuestPageLeave();
      useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
      useUIStore.setState({ openGuestPageId: null });
    }

    await act(async () => root.render(<Probe enabled={false} />));
    await act(async () => next.emit({ ...payload, title: 'Unmounted notification listener' }));
    expect(delivered).toEqual(['Done', 'New runtime']);
    expect(next.readyState).toBe(1); // Other control consumers still own it.

    type DesktopInvokeArgs = { payload?: Record<string, string | boolean | undefined> };
    const desktopCalls: Array<{ cmd: string; args?: DesktopInvokeArgs }> = [];
    Object.defineProperty(window, '__OPENCHAMBER_DESKTOP__', {
      value: { invoke: async (cmd: string, args?: DesktopInvokeArgs) => { desktopCalls.push({ cmd, args }); } },
      configurable: true,
    });
    await notifications.notifyAgentCompletion({
      title: 'Codex Forecast: Reset in 24h',
      body: '9% left',
      tag: 'plugin-ext-0123456789abcdef',
      kind: 'plugin',
      guestId: 'codex-forecast',
      runtimeKey: 'host:srv',
      requireHidden: true,
    });
    expect(desktopCalls).toHaveLength(1);
    expect(desktopCalls[0]).toMatchObject({
      cmd: 'desktop_notify',
      args: {
        payload: {
          title: 'Codex Forecast: Reset in 24h',
          guestId: 'codex-forecast',
          runtimeKey: 'host:srv',
        },
      },
    });
  } finally {
    await act(async () => root.unmount());
    unsubscribeControl();
    configureRuntimeUrlResolver({});
    useUIStore.setState({ nativeNotificationsEnabled: previousSettings.nativeNotificationsEnabled, notificationMode: previousSettings.notificationMode });
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
});
