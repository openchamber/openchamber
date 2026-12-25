import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('a diff keeps its code while its panel is hidden and lets go of it when scrolled away', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({ window: dom, document: dom.document, HTMLElement: dom.HTMLElement, customElements: dom.customElements })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  try {
    const { Virtualizer, VirtualizedFileDiff } = await import('@pierre/diffs');
    const { KeptFileDiff } = await import('./KeptFileDiff');
    const reported: boolean[] = [];
    const original = VirtualizedFileDiff.prototype.setVisibility;
    VirtualizedFileDiff.prototype.setVisibility = (visible) => { reported.push(visible); };
    try {
      let panelShown = true;
      const element = document.createElement('div');
      document.body.append(element);
      Object.defineProperty(element, 'checkVisibility', { value: () => panelShown });
      class Mounted extends KeptFileDiff<undefined> {
        protected override fileContainer: HTMLElement | undefined = element;
      }
      const diff = new Mounted({}, new Virtualizer());

      panelShown = false;
      diff.setVisibility(false);
      panelShown = true;
      diff.setVisibility(true);
      expect(reported).toEqual([]);

      diff.setVisibility(false);
      diff.setVisibility(true);
      expect(reported).toEqual([false, true]);
    } finally {
      VirtualizedFileDiff.prototype.setVisibility = original;
    }
  } finally {
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
