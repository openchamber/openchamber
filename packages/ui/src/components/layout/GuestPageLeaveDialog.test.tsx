import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://dialog.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Text: dom.Text,
  Document: dom.Document,
  DocumentFragment: dom.DocumentFragment,
  ShadowRoot: dom.ShadowRoot,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  SVGElement: dom.SVGElement,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  MouseEvent: dom.MouseEvent,
  KeyboardEvent: dom.KeyboardEvent,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { closeTopmostBackLayer } = await import('@/lib/mobileBackLayers');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const {
  requestGuestPageLeave,
  resetGuestPageDirtyForRuntimeSwitch,
  setGuestPageDirty,
  useGuestPageDirtyStore,
} = await import('@/lib/guests/page-dirty');
const { useGuestsStore } = await import('@/lib/guests/store');
const { useUIStore } = await import('@/stores/useUIStore');
const { GuestPageLeaveDialog } = await import('./GuestPageLeaveDialog');

afterAll(async () => {
  await dom.happyDOM.close();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('GuestPageLeaveDialog shows page title and reason, handles Stay/Leave, and dismisses via mobile back layer', async () => {
  const runtimeKey = getRuntimeKey();
  resetGuestPageDirtyForRuntimeSwitch();
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([{
    id: 'cfg-page',
    name: 'Config',
    pageTitle: 'Config Editor',
    icon: 'window',
    pageEntry: 'page/index.html',
    source: 'path',
    capabilities: { requested: [], granted: [] },
  }], runtimeKey);
  useUIStore.setState({ openGuestPageId: 'cfg-page' });

  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(
        <I18nProvider>
          <GuestPageLeaveDialog />
        </I18nProvider>,
      );
    });

    const token = Symbol('doc-1');
    setGuestPageDirty(token, { guestId: 'cfg-page', runtimeKey, dirty: true, reason: '2 rules not saved yet' });

    // Mobile back layer dismisses the dialog as Stay.
    let decisionPromise!: ReturnType<typeof requestGuestPageLeave>;
    await act(async () => {
      decisionPromise = requestGuestPageLeave();
    });
    const dialog = document.body.querySelector('[data-guest-page-leave-dialog]');
    expect(dialog?.textContent).toContain('Leave with unsaved changes?');
    expect(dialog?.textContent).toContain('Config Editor has unsaved changes.');
    expect(dialog?.textContent).toContain('2 rules not saved yet');

    await act(async () => {
      expect(closeTopmostBackLayer()).toBe(true);
    });
    expect(await decisionPromise).toEqual({ allowed: false });
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();

    await act(async () => {
      useUIStore.getState().closeMainSurfaces();
    });
    expect(useUIStore.getState().openGuestPageId).toBe('cfg-page');
    const buttons = [...document.body.querySelectorAll('button')];
    const leaveButton = buttons.find((button) => button.textContent === 'Leave');
    expect(leaveButton).toBeDefined();
    await act(async () => {
      leaveButton?.click();
    });
    expect(useUIStore.getState().openGuestPageId).toBeNull();
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
  } finally {
    await act(async () => root.unmount());
    resetGuestPageDirtyForRuntimeSwitch();
    useUIStore.setState({ openGuestPageId: null });
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  }
});
