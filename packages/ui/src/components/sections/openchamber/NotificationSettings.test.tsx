import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';

import { I18nProvider } from '@/lib/i18n';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useUIStore } from '@/stores/useUIStore';

import { NotificationSettings } from './NotificationSettings';

describe('NotificationSettings template variables', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;
  let initialEnabled: boolean;
  let initialPolicy: ReturnType<typeof useEnterprisePolicyStore.getState>;
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;

  const globalNames = ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'ResizeObserver', 'localStorage', 'sessionStorage', 'Notification', 'IS_REACT_ACT_ENVIRONMENT'];

  beforeEach(async () => {
    windowInstance = new Window();
    initialEnabled = useUIStore.getState().nativeNotificationsEnabled;
    initialPolicy = useEnterprisePolicyStore.getState();
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    // The template section shows only once the browser has granted notifications.
    const Notification = { permission: 'granted', requestPermission: async () => 'granted' };
    Object.defineProperty(windowInstance, 'Notification', { configurable: true, value: Notification });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: windowInstance.navigator });
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      Event: windowInstance.Event,
      ResizeObserver: windowInstance.ResizeObserver,
      localStorage: windowInstance.localStorage,
      sessionStorage: windowInstance.sessionStorage,
      Notification,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    useUIStore.setState({ nativeNotificationsEnabled: true });
    host = document.createElement('div');
    document.body.append(host);
    const { createRoot } = await import('react-dom/client');
    root = createRoot(host);
  });

  afterEach(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      useUIStore.setState({ nativeNotificationsEnabled: initialEnabled });
      useEnterprisePolicyStore.setState(initialPolicy, true);
      windowInstance.close();
      for (const [name, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  const variables = async ({ isVSCode, status = 'known', remoteMachines }: { isVSCode: boolean; status?: 'known' | 'unknown'; remoteMachines: boolean }) => {
    // The VS Code webview is told apart by the bootstrap config its host injects.
    if (isVSCode) Object.defineProperty(windowInstance, '__VSCODE_CONFIG__', { configurable: true, value: {} });
    useEnterprisePolicyStore.setState({ status, remoteMachines });
    await act(async () => root.render(<I18nProvider><NotificationSettings /></I18nProvider>));
    return [...host.querySelectorAll('code')].map((code) => code.textContent);
  };

  test('lists {machine_name} where machines are allowed', async () => {
    const listed = await variables({ isVSCode: false, remoteMachines: true });
    expect(listed.slice(0, 3)).toEqual(['{project_name}', '{machine_name}', '{worktree}']);
  });

  test('lists {machine_name} while the policy is still loading, as the sidebar shows machines', async () => {
    const listed = await variables({ isVSCode: false, status: 'unknown', remoteMachines: false });
    expect(listed).toContain('{machine_name}');
  });

  test('leaves {machine_name} out while policy blocks machines', async () => {
    const listed = await variables({ isVSCode: false, remoteMachines: false });
    expect(listed).toContain('{project_name}');
    expect(listed).not.toContain('{machine_name}');
  });

  test('leaves {machine_name} out in VS Code, which has no machines', async () => {
    const listed = await variables({ isVSCode: true, remoteMachines: true });
    expect(listed).toContain('{project_name}');
    expect(listed).not.toContain('{machine_name}');
  });
});
