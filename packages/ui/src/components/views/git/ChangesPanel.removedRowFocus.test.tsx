import React, { act } from 'react';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  dom.happyDOM.setWindowSize({ width: 1280, height: 800 });
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver, customElements: dom.customElements,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterAll(async () => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  await dom.happyDOM.close();
});

const nameOf = (index: number) => `file-${String(index).padStart(4, '0')}.ts`;
const noop = () => {};

const mount = async (count: number, list: 'changes' | 'comparison') => {
  const { createRoot } = await import('react-dom/client');
  const { ChangesPanel } = await import('./ChangesPanel');
  const { FileTree } = await import('../diffView/DiffFileNavigation');
  const { I18nProvider } = await import('@/lib/i18n');
  let remove: (path: string) => void = noop;
  function List() {
    const [paths, setPaths] = React.useState(() => Array.from({ length: count }, (_, index) => nameOf(index)));
    remove = (path) => setPaths((previous) => previous.filter((candidate) => candidate !== path));
    const files = React.useMemo(() => paths.map((path) => ({ path, index: ' ', working_dir: 'M', insertions: 1, deletions: 0, isNew: false })), [paths]);
    if (list === 'comparison') return <FileTree changedFiles={files} selectedFile={null} onSelectFile={noop} onToggleReviewed={remove} />;
    return <ChangesPanel
      groups={[{
        id: 'working', title: 'Changes', entries: files, statsScope: 'working', actionSymbol: '+', actionAllLabel: 'Stage all',
        getActionLabel: () => 'Stage', onActionFile: remove, onActionAll: noop, onViewDiff: noop, onRevertFile: noop,
        review: { isReviewed: () => false, onToggle: remove },
      }]}
      diffStats={undefined}
      revertingPaths={new Set()}
      alwaysTree
    />;
  }
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<I18nProvider><List /></I18nProvider>));
  const row = (index: number) => host.querySelector<HTMLElement>(`button[title="${nameOf(index)}"]`);
  return {
    row,
    reviewButton: (index: number) => row(index)?.parentElement?.querySelector<HTMLElement>('button[aria-pressed]') ?? null,
    focus: (node: HTMLElement | null) => act(async () => node?.focus()),
    press: (type: 'keydown' | 'pointerdown') => act(async () => {
      document.activeElement?.dispatchEvent(new window.KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true }));
    }),
    remove: (index: number) => act(async () => remove(nameOf(index))),
    scrollTo: (top: number) => act(async () => {
      const scroller = host.querySelector<HTMLElement>('.overlay-scrollbar-target');
      if (!scroller) throw new Error('the list did not render');
      scroller.scrollTop = top;
      scroller.dispatchEvent(new window.Event('scroll'));
    }),
    unmount: () => act(async () => { root.unmount(); host.remove(); }),
  };
};

for (const count of [5, 300]) {
  test(`staging the focused one of ${count} files with Space moves focus to the next file, and to the previous one at the end`, async () => {
    const list = await mount(count, 'changes');
    await list.focus(list.row(2));
    await list.press('keydown');
    expect(list.row(2)).toBeNull();
    expect(document.activeElement).toBe(list.row(3));

    await list.scrollTo(count * 34);
    await list.focus(list.row(count - 1));
    await list.press('keydown');
    expect(list.row(count - 1)).toBeNull();
    expect(document.activeElement).toBe(list.row(count - 2));
    await list.unmount();
  });
}

test('a file staged after the list was scrolled away hands focus to the next one', async () => {
  const list = await mount(300, 'changes');
  await list.focus(list.row(2));
  await list.scrollTo(6800);
  expect(list.row(5)).toBeNull();
  await list.press('keydown');
  expect(document.activeElement).toBe(list.row(3));
  await list.unmount();
});

for (const kind of ['changes', 'comparison'] as const) {
  test(`marking a file reviewed in the ${kind} list moves focus to the same button of the next file`, async () => {
    const list = await mount(5, kind);
    await list.focus(list.reviewButton(1));
    await list.press('keydown');
    await list.remove(1);
    expect(list.reviewButton(2)).not.toBeNull();
    expect(document.activeElement).toBe(list.reviewButton(2));
    await list.unmount();
  });
}

test('a pressed button and a focus that already moved on are left alone', async () => {
  const list = await mount(5, 'changes');
  await list.focus(list.reviewButton(1));
  await list.press('pointerdown');
  await list.remove(1);
  expect(document.activeElement).toBe(document.body);

  await list.focus(list.row(2));
  await list.press('keydown');
  await list.focus(list.row(0));
  await list.remove(3);
  expect(document.activeElement).toBe(list.row(0));
  await list.unmount();
});
