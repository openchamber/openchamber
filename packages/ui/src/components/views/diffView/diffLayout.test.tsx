import React, { act } from 'react';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://localhost', width: 1400, height: 900 });
const originals = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterAll(async () => {
  await dom.happyDOM.abort();
  for (const [name, value] of originals) {
    if (value) Object.defineProperty(globalThis, name, value);
    else Reflect.deleteProperty(globalThis, name);
  }
});

test('Dynamic splits modified files in a wide window and keeps new files and narrow windows inline', async () => {
  const { createRoot } = await import('react-dom/client');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useDiffLayout } = await import('./diffLayout');
  const shown = { modified: '', added: '', menu: '' };
  const Probe = () => {
    const { getLayoutForFile, modifiedFileLayout } = useDiffLayout();
    shown.modified = getLayoutForFile({ path: 'modified.ts', isNew: false });
    shown.added = getLayoutForFile({ path: 'added.ts', isNew: true });
    shown.menu = modifiedFileLayout;
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const resize = (width: number) => act(async () => {
    dom.happyDOM.setViewport({ width, height: 900 });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  try {
    await act(async () => {
      useUIStore.setState({ diffLayoutPreference: 'dynamic', diffFileLayout: {} });
      root.render(<Probe />);
    });
    expect(shown).toEqual({ modified: 'side-by-side', added: 'inline', menu: 'side-by-side' });

    await resize(1000);
    expect(shown).toEqual({ modified: 'inline', added: 'inline', menu: 'inline' });

    await resize(1400);
    expect(shown.modified).toBe('side-by-side');

    await act(async () => useUIStore.getState().setDiffFileLayout('modified.ts', 'inline'));
    expect(shown).toEqual({ modified: 'inline', added: 'inline', menu: 'side-by-side' });

    await act(async () => useUIStore.getState().setDiffLayoutForAllFiles('side-by-side'));
    expect(shown).toEqual({ modified: 'side-by-side', added: 'side-by-side', menu: 'side-by-side' });
  } finally {
    await act(async () => root.unmount());
  }
});
