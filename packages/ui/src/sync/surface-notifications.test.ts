import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { Action } from 'sonner';

import { toast } from '@/components/ui';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { NotificationPayload, RuntimeAPIs } from '@/lib/api/types';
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
import { handleUiNotificationEvent } from './surface-notifications';

afterEach(() => {
  registerRuntimeAPIs(null);
  cancelGuestPageLeave();
  useUIStore.setState({ openGuestPageId: null, isSettingsDialogOpen: false });
});

describe('handleUiNotificationEvent', () => {
  test('hands the run of a question without a session to the notification, so its click opens that run', () => {
    const sent: NotificationPayload[] = [];
    const unavailable = (): never => { throw new Error('not used here'); };
    const apis: RuntimeAPIs = {
      get runtime(): never { return unavailable(); },
      get terminal(): never { return unavailable(); },
      get git(): never { return unavailable(); },
      get settings(): never { return unavailable(); },
      get permissions(): never { return unavailable(); },
      get sourceControl(): never { return unavailable(); },
      get files(): never { return unavailable(); },
      notifications: { notifyAgentCompletion: async (payload?: NotificationPayload) => { if (payload) sent.push(payload); return true; }, canNotify: () => true },
    };
    registerRuntimeAPIs(apis);
    handleUiNotificationEvent({ kind: 'question', title: 'Input needed', tag: 'question-workflow-run:wf_1', directory: '/work/app', workflowRunId: 'wf_1' }, 'global');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ workflowRunId: 'wf_1', directory: '/work/app' });
  });

  test('forwards guestId and guards leaving a dirty full-screen page when the focused plugin toast Open action is clicked', async () => {
    const sent: NotificationPayload[] = [];
    const unavailable = (): never => { throw new Error('not used here'); };
    const apis: RuntimeAPIs = {
      runtime: { platform: 'web', isDesktop: false, isVSCode: false, label: 'Web' },
      get terminal(): never { return unavailable(); },
      get git(): never { return unavailable(); },
      get settings(): never { return unavailable(); },
      get permissions(): never { return unavailable(); },
      get sourceControl(): never { return unavailable(); },
      get files(): never { return unavailable(); },
      notifications: { notifyAgentCompletion: async (payload?: NotificationPayload) => { if (payload) sent.push(payload); return true; }, canNotify: () => true },
    };
    registerRuntimeAPIs(apis);

    const prevGlobals = {
      window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
      document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
      localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
      Element: Object.getOwnPropertyDescriptor(globalThis, 'Element'),
      HTMLElement: Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement'),
      Node: Object.getOwnPropertyDescriptor(globalThis, 'Node'),
      IS_REACT_ACT_ENVIRONMENT: Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT'),
    };
    const dom = new Window();
    Object.defineProperty(dom.document, 'visibilityState', { configurable: true, value: 'visible' });
    dom.document.hasFocus = () => true;
    for (const [name, value] of Object.entries({
      window: dom,
      document: dom.document,
      localStorage: dom.localStorage,
      Element: dom.Element,
      HTMLElement: dom.HTMLElement,
      Node: dom.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    })) {
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    const { createRoot } = await import('react-dom/client');
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);

    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useGuestsStore.getState().replaceCatalog([
      { id: 'dirty-page', name: 'Dirty Page', icon: 'notification-3', enabled: true, pageEntry: 'page/index.html', capabilities: { requested: ['notify'], granted: ['notify'] } },
      { id: 'other-ext', name: 'Other Ext', icon: 'notification-3', enabled: true, pageEntry: 'page/index.html', capabilities: { requested: ['notify'], granted: ['notify'] } },
    ], runtimeKey);

    let capturedAction: Action | undefined;
    const toastSpy = spyOn(toast, 'info').mockImplementation((_title, options) => {
      const action = options?.action;
      if (action instanceof Object && 'onClick' in action && 'label' in action) {
        capturedAction = action;
      }
      return 'toast-id';
    });

    const token = Symbol('sync-toast-dirty');
    useUIStore.setState({ openGuestPageId: 'dirty-page' });
    setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey, dirty: true });
    const waitForPendingLeave = () => new Promise<void>((resolve) => {
      if (useGuestPageDirtyStore.getState().pendingLeave) { resolve(); return; }
      const unsub = useGuestPageDirtyStore.subscribe((state) => {
        if (state.pendingLeave) { unsub(); resolve(); }
      });
    });

    try {
      handleUiNotificationEvent({
        kind: 'plugin',
        title: 'Other Ext: Alert',
        body: 'Check status',
        tag: 'plugin-ext-sync-toast',
        guestId: 'other-ext',
        showWhenFocused: true,
      }, 'global');

      expect(sent[0]).toMatchObject({ guestId: 'other-ext' });
      expect(capturedAction?.label).toBe('Open');
      if (!capturedAction) throw new Error('expected Open action on sync plugin toast');
      const action = capturedAction;

      await act(async () => {
        root.render(React.createElement('button', { type: 'button', onClick: action.onClick }, 'Open'));
      });
      const clickOpen = () => {
        const button = host.querySelector('button');
        if (!button) throw new Error('expected Open button');
        button.click();
      };

      await act(async () => {
        clickOpen();
        await waitForPendingLeave();
      });
      expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
      await act(async () => { cancelGuestPageLeave(); await Promise.resolve(); });
      expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');

      await act(async () => {
        clickOpen();
        await waitForPendingLeave();
      });
      await act(async () => { confirmGuestPageLeave(); await Promise.resolve(); await Promise.resolve(); });
      expect(useUIStore.getState().openGuestPageId).toBe('other-ext');
    } finally {
      await act(async () => root.unmount());
      toastSpy.mockRestore();
      clearGuestPageDirty(token);
      useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
      for (const [name, prev] of Object.entries(prevGlobals)) {
        if (prev) Object.defineProperty(globalThis, name, prev);
        else Reflect.deleteProperty(globalThis, name);
      }
      await dom.happyDOM.close();
    }
  });
});
