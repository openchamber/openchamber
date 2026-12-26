import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('another editor adds no style rules to the page', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, Node: dom.Node, HTMLElement: dom.HTMLElement,
    MutationObserver: dom.MutationObserver, getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  try {
    const { EditorView } = await import('@codemirror/view');
    const { timerCaretBlink } = await import('./caretBlink');
    const { indentGuides } = await import('./indentGuides');
    const { stickyScope } = await import('./stickyScope');
    const { codeFolding } = await import('./codeFolding');
    const open = () => new EditorView({ doc: 'text', parent: document.body, extensions: [timerCaretBlink(), indentGuides(), stickyScope(), codeFolding()] });
    const rules = () => [...document.querySelectorAll('style')].map((style) => style.textContent).join('');
    const first = open();
    const before = rules();
    expect(before).toContain('oc-caret-hidden');
    const second = open();
    expect(rules()).toBe(before);
    first.destroy();
    second.destroy();
  } finally {
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
