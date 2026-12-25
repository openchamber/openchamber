import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('waking a diff inside its own scroller does not tell the app the window was resized', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const frames: Array<() => void> = [];
  Object.assign(dom, { requestAnimationFrame: (run: () => void) => frames.push(run) });
  for (const [name, value] of Object.entries({ window: dom, document: dom.document, HTMLElement: dom.HTMLElement, customElements: dom.customElements, Event: dom.Event })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  try {
    const { wakeVirtualizer } = await import('./sharedVirtualizer');
    const root = document.createElement('div');
    const heard = { resize: 0, scroll: 0, rerender: 0 };
    window.addEventListener('resize', () => { heard.resize += 1; });
    root.addEventListener('scroll', () => { heard.scroll += 1; });
    // SAFETY: waking uses nothing of the diff but rerender, and nothing of the virtualizer but its root.
    const diff = { rerender: () => { heard.rerender += 1; } } as unknown as Parameters<typeof wakeVirtualizer>[0];
    const wake = (target: Document | HTMLElement) => {
      const shared = { root: target, release: () => {} } as unknown as Parameters<typeof wakeVirtualizer>[1];
      wakeVirtualizer(diff, shared, () => {});
      while (frames.length > 0) frames.shift()?.();
    };
    wake(root);
    expect(heard).toEqual({ resize: 0, scroll: 2, rerender: 2 });
    wake(document);
    expect(heard.resize).toBe(2);
  } finally {
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
