import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import {
  cancelGuestPageLeave,
  clearGuestPageDirty,
  confirmGuestPageLeave,
  setGuestPageDirty,
  useGuestPageDirtyStore,
} from '@/lib/guests/page-dirty';
import { useGuestsStore } from '@/lib/guests/store';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';

import { useDesktopExtensionClicks } from './useDesktopExtensionClicks';

const Harness = () => {
  useDesktopExtensionClicks();
  return null;
};

let dom: Window;
let root: Root;
const originals = new Map<string, PropertyDescriptor | undefined>();
let previousRuntimeKey = '';

beforeEach(() => {
  previousRuntimeKey = getRuntimeKey();
  dom = new Window({ url: 'http://127.0.0.1:5173/' });
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  await act(async () => root.unmount());
  switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: previousRuntimeKey, clientToken: null });
  useGuestsStore.getState().resetForRuntimeSwitch(previousRuntimeKey);
  useUIStore.setState({ openGuestPageId: null, isSettingsDialogOpen: false });
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  originals.clear();
  await dom.happyDOM.close();
});

test('opens local extension clicks in-window when local origin is active under a url runtime key and forwards remote host clicks via IPC', async () => {
  const localUrlKey = 'url:http://127.0.0.1:5173';
  switchRuntimeEndpoint({ apiBaseUrl: 'http://127.0.0.1:3901', runtimeKey: localUrlKey, clientToken: null });
  useGuestsStore.getState().resetForRuntimeSwitch(localUrlKey);
  useGuestsStore.getState().replaceCatalog([{
    id: 'codex-forecast',
    name: 'Codex Forecast',
    icon: 'notification-3',
    enabled: true,
    pageEntry: 'page/index.html',
    capabilities: { requested: ['notify'], granted: ['notify'] },
  }], localUrlKey);

  let pending: { guestId: string; runtimeKey?: string } | null = { guestId: 'codex-forecast', runtimeKey: 'local' };
  const invokes: Array<{ cmd: string; args?: Record<string, string> }> = [];
  Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { value: { runtime: 'electron' }, configurable: true });
  Object.defineProperty(window, '__OPENCHAMBER_LOCAL_ORIGIN__', { value: 'http://127.0.0.1:3901', configurable: true });
  Object.defineProperty(window, '__OPENCHAMBER_DESKTOP__', {
    value: {
      invoke: async (cmd: string, args?: Record<string, string>) => {
        invokes.push({ cmd, args });
        if (cmd === 'desktop_take_pending_extension') {
          const next = pending;
          pending = null;
          return next;
        }
        return { opened: true };
      },
    },
    configurable: true,
  });

  await act(async () => root.render(<Harness />));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Local origin active under url:... runtime key opens in-window instead of spawning another host window.
  expect(useUIStore.getState().openGuestPageId).toBe('codex-forecast');
  expect(invokes.map((entry) => entry.cmd)).toEqual(['desktop_take_pending_extension']);

  // Remote host click delegates to desktop_open_host_extension IPC.
  pending = { guestId: 'codex-forecast', runtimeKey: 'host:srv-remote' };
  await act(async () => {
    window.dispatchEvent(new window.Event('openchamber:extension-waiting'));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(invokes.at(-1)).toEqual({
    cmd: 'desktop_open_host_extension',
    args: { runtimeKey: 'host:srv-remote', guestId: 'codex-forecast' },
  });
});

test('guards leaving an active dirty full-screen extension page on desktop pending clicks and preserves Settings on Stay', async () => {
  const runtimeKey = getRuntimeKey();
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([
    {
      id: 'dirty-page',
      name: 'Dirty Page',
      icon: 'notification-3',
      enabled: true,
      pageEntry: 'page/index.html',
      capabilities: { requested: ['notify'], granted: ['notify'] },
    },
    {
      id: 'other-page',
      name: 'Other Page',
      icon: 'notification-3',
      enabled: true,
      pageEntry: 'page/index.html',
      capabilities: { requested: ['notify'], granted: ['notify'] },
    },
  ], runtimeKey);

  let pending: { guestId: string; runtimeKey?: string } | null = null;
  Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { value: { runtime: 'electron' }, configurable: true });
  Object.defineProperty(window, '__OPENCHAMBER_DESKTOP__', {
    value: {
      invoke: async (cmd: string) => {
        if (cmd === 'desktop_take_pending_extension') {
          const next = pending;
          pending = null;
          return next;
        }
        return null;
      },
    },
    configurable: true,
  });

  const token = Symbol('dirty-desktop-doc');
  useUIStore.setState({ openGuestPageId: 'dirty-page', isSettingsDialogOpen: true });
  setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey, dirty: true, reason: 'Unsaved rules' });
  const waitForPendingLeave = () => new Promise<void>((resolve) => {
    if (useGuestPageDirtyStore.getState().pendingLeave) { resolve(); return; }
    const unsub = useGuestPageDirtyStore.subscribe((state) => {
      if (state.pendingLeave) { unsub(); resolve(); }
    });
  });

  try {
    await act(async () => root.render(<Harness />));

    // Clicking a notification for a different extension asks before closing Settings or replacing the dirty page.
    pending = { guestId: 'other-page', runtimeKey };
    await act(async () => {
      window.dispatchEvent(new window.Event('openchamber:extension-waiting'));
      await waitForPendingLeave();
    });
    expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
    expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);

    // Stay keeps both the dirty page and Settings open.
    await act(async () => { cancelGuestPageLeave(); await Promise.resolve(); });
    expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);

    // Same-id notification closes Settings without prompting to leave the dirty page.
    pending = { guestId: 'dirty-page', runtimeKey };
    await act(async () => {
      window.dispatchEvent(new window.Event('openchamber:extension-waiting'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);

    // Confirming Leave on a different extension switches to the target page cleanly.
    useUIStore.setState({ isSettingsDialogOpen: true });
    pending = { guestId: 'other-page', runtimeKey };
    await act(async () => {
      window.dispatchEvent(new window.Event('openchamber:extension-waiting'));
      await waitForPendingLeave();
    });
    await act(async () => { confirmGuestPageLeave(); await Promise.resolve(); await Promise.resolve(); });
    expect(useUIStore.getState().openGuestPageId).toBe('other-page');
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
  } finally {
    clearGuestPageDirty(token);
    cancelGuestPageLeave();
  }
});
