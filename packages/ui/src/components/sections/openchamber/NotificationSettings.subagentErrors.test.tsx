import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import { I18nProvider } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { NotificationSettings } from './NotificationSettings';

describe('subagent error notification toggle', () => {
  const original = useUIStore.getState();
  let dom: Window;
  let root: Root;
  let globals: Map<string, PropertyDescriptor | undefined>;

  const render = async () => {
    await act(async () => {
      root.render(<I18nProvider><NotificationSettings /></I18nProvider>);
    });
  };
  const findRow = () => document.querySelector<HTMLElement>('[data-settings-item="notifications.subagentErrors"]');
  const row = () => {
    const element = findRow();
    if (!element) throw new Error('Expected the subagent error row');
    return element;
  };

  const toggle = () => {
    const element = row().querySelector<HTMLElement>('[role="switch"]');
    if (!element) throw new Error('Expected the subagent error switch');
    return element;
  };

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    globals = new Map();
    for (const [name, value] of Object.entries({
      window: dom,
      document: dom.document,
      HTMLElement: dom.HTMLElement,
      Element: dom.Element,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      PointerEvent: dom.PointerEvent,
      HTMLInputElement: dom.HTMLInputElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    })) {
      globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    Reflect.set(dom, '__OPENCHAMBER_ELECTRON__', { runtime: 'electron' });
    useUIStore.setState({
      nativeNotificationsEnabled: true,
      notificationMode: 'always',
      notifyOnError: false,
      notifyOnSubagentErrors: true,
    });
    root = createRoot(document.body);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useUIStore.setState(original, true);
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    dom.close();
  });

  test('sits under agent errors disabled while errors are off, keeping its remembered value', async () => {
    await render();
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(toggle().getAttribute('aria-disabled')).toBe('true');

    await act(async () => useUIStore.setState({ notifyOnSubagentErrors: false }));
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(toggle().getAttribute('aria-disabled')).toBe('true');

    await act(async () => useUIStore.setState({ notifyOnError: true }));
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(toggle().getAttribute('aria-disabled')).toBeNull();
  });

  test('stays editable with pop-ups off, since pushes still follow it, and leaves agent errors on', async () => {
    useUIStore.setState({ nativeNotificationsEnabled: false, notifyOnError: true, notifyOnSubagentErrors: false });
    await render();
    expect(toggle().getAttribute('aria-checked')).toBe('false');

    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(useUIStore.getState().notifyOnSubagentErrors).toBe(true);

    await act(async () => toggle().click());
    expect(useUIStore.getState().notifyOnSubagentErrors).toBe(false);
    expect(useUIStore.getState().notifyOnError).toBe(true);
    expect(useUIStore.getState().nativeNotificationsEnabled).toBe(false);
  });

  test('is hidden with pop-ups off in VS Code, which has no pushes', async () => {
    Reflect.deleteProperty(dom, '__OPENCHAMBER_ELECTRON__');
    Reflect.set(dom, '__VSCODE_CONFIG__', {});
    useUIStore.setState({ nativeNotificationsEnabled: false, notifyOnError: true });
    await render();
    expect(findRow()).toBeNull();

    await act(async () => useUIStore.setState({ nativeNotificationsEnabled: true }));
    expect(findRow()).not.toBeNull();
  });
});
