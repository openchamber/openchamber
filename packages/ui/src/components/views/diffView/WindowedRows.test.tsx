import React, { act } from 'react';
import { expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';

const keysOf = (count: number) => Array.from({ length: count }, (_, index) => `file-${index}`);

const withDom = async (run: () => Promise<void>) => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({ window: dom, document: dom.document, HTMLElement: dom.HTMLElement, Event: dom.Event, requestAnimationFrame: (): number => 1, cancelAnimationFrame: () => {}, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  try {
    await run();
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
};

test('far rows leave the list, kept and held rows stay with their state, a held one with its neighbors, when files are added above', () => withDom(async () => {
  const { createRoot } = await import('react-dom/client');
  const { useWindowedRow } = await import('./useWindowedRow');
  const { WindowedRows } = await import('./WindowedRows');
  const watched = new Map<Element, (near: boolean) => void>();
  const observeRow = (node: Element, update: (near: boolean) => void) => {
    watched.set(node, update);
    return () => { watched.delete(node); };
  };
  const ignore = () => {};
  function Row({ name }: { name: string }) {
    const [draft, setDraft] = React.useState(false);
    const observe = useWindowedRow(name, draft, observeRow);
    const ref = React.useCallback((node: HTMLButtonElement | null) => (node ? observe(node, ignore) : undefined), [observe]);
    return <button ref={ref} data-row={name} data-draft={draft} onClick={() => setDraft((value) => !value)} />;
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = (keys: string[], kept: string[] = []) => act(async () => root.render(
    <WindowedRows rowKeys={keys} keptKeys={new Set(kept)} initialRows={10} observeRow={observeRow} gapClassName="">
      {(index) => <Row name={keys[index]} />}
    </WindowedRows>,
  ));
  const row = (name: string) => host.querySelector<HTMLElement>(`[data-row="${name}"]`);
  const report = (node: Element | null | undefined, near: boolean) => act(async () => { if (node) watched.get(node)?.(near); });
  const gaps = () => [...host.querySelectorAll('[data-row-gap]')];
  const covered = () => host.querySelectorAll('[data-row]').length + gaps().reduce((sum, gap) => sum + Number(gap.getAttribute('data-row-gap')), 0);

  const keys = keysOf(1000);
  await render(keys, ['file-500']);
  expect(row('file-0')).not.toBeNull();
  expect(row('file-900')).toBeNull();
  expect(row('file-500')).not.toBeNull();
  expect(host.querySelectorAll('[data-row]').length).toBeLessThan(100);
  expect(covered()).toBe(1000);

  await act(async () => row('file-3')?.click());
  const drafted = row('file-3');
  const lastGap = gaps().at(-1);
  await report(lastGap, true);
  expect(row('file-999')).not.toBeNull();
  for (const name of keys.slice(0, 50)) await report(row(name), false);
  expect(row('file-0')).toBeNull();
  expect(row('file-3')).toBe(drafted);
  const names = [...host.querySelectorAll('[data-row]')].map((node) => node.getAttribute('data-row'));
  expect(names.slice(0, 4)).toEqual(['file-2', 'file-3', 'file-4', 'file-500']);
  expect(covered()).toBe(1000);

  await render([...Array.from({ length: 30 }, (_, index) => `added-${index}`), ...keys], ['file-500']);
  expect(row('file-3')).toBe(drafted);
  expect(drafted?.getAttribute('data-draft')).toBe('true');
  expect(covered()).toBe(1030);

  jest.useFakeTimers();
  await act(async () => drafted?.click());
  const next = row('file-4');
  expect(next).not.toBeNull();
  await act(async () => next?.click());
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(row('file-4')).toBe(next);
  expect(row('file-5')).not.toBeNull();
  expect(row('file-2')).toBeNull();
  await act(async () => next?.click());
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(row('file-4')).toBeNull();
  jest.useRealTimers();
  await act(async () => root.unmount());
  expect(watched.size).toBe(0);
}));

test('a row whose element is attached again stays in the list', () => withDom(async () => {
  const { createRoot } = await import('react-dom/client');
  const { useWindowedRow } = await import('./useWindowedRow');
  const { WindowedRows } = await import('./WindowedRows');
  const observeRow = () => () => {};
  const kept = new Set<string>();
  function Row({ name }: { name: string }) {
    const observe = useWindowedRow(name, false, observeRow);
    const ref = React.useCallback((node: HTMLButtonElement | null) => (node ? observe(node, () => {}) : undefined), [observe]);
    return <button ref={ref} data-row={name} />;
  }
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(
    <React.StrictMode>
      <WindowedRows rowKeys={['retry.ts']} keptKeys={kept} initialRows={24} observeRow={observeRow} gapClassName="">
        {() => <Row name="retry.ts" />}
      </WindowedRows>
    </React.StrictMode>,
  ));
  expect(host.querySelector('[data-row="retry.ts"]')).not.toBeNull();
  expect(host.querySelector('[data-row-gap]')).toBeNull();
  await act(async () => root.unmount());
}));

test('a jump past the mounted rows shows the rows of the new place before the scroll event ends', () => withDom(async () => {
  const { createRoot } = await import('react-dom/client');
  const { useIntersectionRows } = await import('@/hooks/useIntersectionRows');
  const { useWindowedRow } = await import('./useWindowedRow');
  const { WindowedRows } = await import('./WindowedRows');
  class SilentObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver');
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, writable: true, value: SilentObserver });
  const keys = keysOf(1000);
  const none = new Set<string>();
  function Row({ name, observeRow }: { name: string; observeRow: ReturnType<typeof useIntersectionRows> }) {
    const observe = useWindowedRow(name, false, observeRow);
    const ref = React.useCallback((node: HTMLButtonElement | null) => (node ? observe(node, () => {}) : undefined), [observe]);
    return <button ref={ref} data-row={name} />;
  }
  function List() {
    const scroller = React.useRef<HTMLDivElement>(null);
    const observeRow = useIntersectionRows(scroller, true, 400);
    return (
      <div ref={scroller} data-scroller="">
        <WindowedRows rowKeys={keys} keptKeys={none} initialRows={10} observeRow={observeRow} gapClassName="">
          {(index) => <Row name={keys[index]} observeRow={observeRow} />}
        </WindowedRows>
      </div>
    );
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<List />));
  const scroller = host.querySelector<HTMLElement>('[data-scroller]');
  if (!scroller) throw new Error('the list did not render');
  const boxAt = (top: number, height: number) => new window.DOMRect(0, top, 300, height);
  Object.defineProperty(scroller, 'clientHeight', { value: 800 });
  scroller.getBoundingClientRect = () => boxAt(0, 800);
  const place = () => {
    let top = -scroller.scrollTop;
    for (const node of scroller.querySelectorAll<HTMLElement>('[data-row], [data-row-gap]')) {
      const box = boxAt(top, 32 * Number(node.getAttribute('data-row-gap') ?? 1));
      node.getBoundingClientRect = () => box;
      top += box.height;
    }
  };
  const row = (name: string) => host.querySelector(`[data-row="${name}"]`);
  const jumpTo = (top: number) => {
    scroller.scrollTop = top;
    place();
    scroller.dispatchEvent(new window.Event('scroll'));
  };

  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  jumpTo(1000 * 32 - 800);
  expect(row('file-999')).not.toBeNull();
  expect(row('file-975')).not.toBeNull();
  expect(row('file-900')).toBeNull();
  jumpTo(500 * 32);
  expect(row('file-500')).not.toBeNull();
  expect(row('file-524')).not.toBeNull();
  expect(row('file-560')).toBeNull();
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

  await act(async () => root.unmount());
  if (original) Object.defineProperty(globalThis, 'IntersectionObserver', original);
  else Reflect.deleteProperty(globalThis, 'IntersectionObserver');
}));
