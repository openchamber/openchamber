import React, { act } from 'react';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Node: dom.Node,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    KeyboardEvent: dom.KeyboardEvent,
    MouseEvent: dom.MouseEvent,
    PointerEvent: dom.PointerEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterAll(() => {
  dom.close();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const renderMenu = async (show: boolean) => {
  const { createRoot } = await import('react-dom/client');
  const { ScheduledTaskProjectSortMenu } = await import('./ScheduledTaskProjectSortMenu');
  const { I18nProvider } = await import('@/lib/i18n');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <I18nProvider>
        <ScheduledTaskProjectSortMenu show={show} label="Where to run" />
      </I18nProvider>,
    ));
    return {
      label: container.textContent?.trim() ?? null,
      trigger: container.querySelector('button[aria-label="Sort projects"]') !== null,
    };
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
};

describe('ScheduledTaskProjectSortMenu', () => {
  test('keeps the picker label and hides the sort trigger when there are not enough projects', async () => {
    expect(await renderMenu(false)).toEqual({ label: 'Where to run', trigger: false });
  });

  test('shows the picker label beside the sort trigger when sorting is available', async () => {
    expect(await renderMenu(true)).toEqual({ label: 'Where to runManual', trigger: true });
  });
});
