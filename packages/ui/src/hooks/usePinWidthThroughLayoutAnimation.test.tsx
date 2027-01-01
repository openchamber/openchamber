import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('the chat keeps its width for the frame of the click, then takes the end width once', async () => {
  const dom = new Window({ url: 'http://localhost' });
  let frames: Array<(() => void) | null> = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Node: dom.Node,
    MutationObserver: dom.MutationObserver, DOMRect: dom.DOMRect, getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (callback: () => void) => frames.push(callback),
    cancelAnimationFrame: (id: number) => { frames[id - 1] = null; },
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const nextFrame = async () => {
    const due = frames;
    frames = [];
    await act(async () => due.forEach((callback) => callback?.()));
  };
  const { createRoot } = await import('react-dom/client');
  const { holdLayoutTransition } = await import('@/lib/layoutAnimation');
  const { usePinWidthThroughLayoutAnimation } = await import('./usePinWidthThroughLayoutAnimation');
  Object.assign(dom, { requestAnimationFrame: globals.requestAnimationFrame, cancelAnimationFrame: globals.cancelAnimationFrame });
  let panelWidth = 0;
  const widthOf = (element: HTMLElement, width: () => number) => {
    element.getBoundingClientRect = () => new DOMRect(0, 0, width(), 100);
    Object.defineProperty(element, 'clientWidth', { get: width });
  };
  const Chat = () => {
    const pin = usePinWidthThroughLayoutAnimation();
    return <div data-row=""><div className="oc-chat-gap" /><div className="oc-chat-frame"><div data-area=""><div ref={pin} data-chat="" /></div></div><div data-context-panel="" data-zone-axis="width" /></div>;
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Chat />));
    const find = (selector: string) => {
      const element = host.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(selector);
      return element;
    };
    const [chat, panel] = [find('[data-chat]'), find('[data-context-panel]')];
    widthOf(find('[data-row]'), () => 1200);
    widthOf(find('[data-area]'), () => 1200 - panelWidth);
    widthOf(panel, () => panelWidth);
    const toggle = (target: number) => {
      panel.dataset.targetWidth = String(target);
      return holdLayoutTransition();
    };

    const landed = toggle(500);
    expect(chat.style.width).toBe('1200px');
    await nextFrame();
    expect(chat.style.width).toBe('1200px');
    await nextFrame();
    expect(chat.style.width).toBe('700px');
    panelWidth = 500;
    landed();
    await nextFrame();
    expect(chat.style.width).toBe('');

    // Closed and opened again before the held frame is over: no trace of the first target.
    const closing = toggle(0);
    expect(chat.style.width).toBe('700px');
    panel.dataset.targetWidth = '300';
    await nextFrame();
    expect(chat.style.width).toBe('700px');
    await nextFrame();
    expect(chat.style.width).toBe('900px');
    closing();
    await nextFrame();
    expect(chat.style.width).toBe('');

    // Settled before the held frame is over: nothing stays pinned.
    panelWidth = 300;
    toggle(0)();
    await nextFrame();
    await nextFrame();
    await nextFrame();
    expect(chat.style.width).toBe('');

    // The panel already stands at its new size, as on a session switch: no frame at the old width.
    panelWidth = 300;
    const switched = toggle(0);
    expect(chat.style.width).toBe('900px');
    panelWidth = 0;
    await act(async () => { panel.dataset.targetWidth = '6'; });
    expect(chat.style.width).not.toBe('900px');
    switched();
    await nextFrame();
    await nextFrame();
    expect(chat.style.width).toBe('');
    panelWidth = 300;

    // The gap beside a closing sidebar is still to open: the end width leaves room for it.
    const gap = find('.oc-chat-gap');
    gap.style.setProperty('--oc-chat-gap', '8px');
    gap.style.width = '0px';
    const withGap = toggle(0);
    expect(chat.style.width).toBe('900px');
    expect(chat.hasAttribute('data-final-width')).toBe(false);
    await nextFrame();
    await nextFrame();
    expect(chat.style.width).toBe('1192px');
    expect(chat.hasAttribute('data-final-width')).toBe(true);
    withGap();
    await nextFrame();
    expect(chat.style.width).toBe('');
    expect(chat.hasAttribute('data-final-width')).toBe(false);
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
