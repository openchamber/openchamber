import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { createKeyboardFollowGlide } from './keyboardFollowGlide';

const KEYBOARD_PX = 300;
const VIEWPORT_PX = 400;
const GLOBALS = ['window', 'document', 'getComputedStyle', 'ResizeObserver', 'CSS', 'DOMMatrixReadOnly', 'DOMRect'] as const;

describe('the transcript riding the closing keyboard', () => {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  let dom: Window;
  let frames: FrameRequestCallback[] = [];
  let resized: (() => void) | null = null;

  beforeEach(() => {
    dom = new Window();
    frames = [];
    resized = null;
    class TestResizeObserver {
      constructor(callback: () => void) { resized = callback; }
      observe() {}
      disconnect() { resized = null; }
    }
    const values = {
      window: dom,
      document: dom.document,
      getComputedStyle: () => ({ transform: 'none' }),
      ResizeObserver: TestResizeObserver,
      CSS: dom.CSS,
      DOMRect: dom.DOMRect,
      DOMMatrixReadOnly: class { m42 = 0; },
    };
    for (const name of GLOBALS) {
      saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: values[name] });
    }
    Object.assign(dom, {
      requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
      cancelAnimationFrame: () => { frames = []; },
    });
  });

  afterEach(() => {
    for (const name of GLOBALS) {
      const descriptor = saved.get(name);
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  const mount = (scrollHeight: number) => {
    dom.document.body.innerHTML = '<div id="scroll"><div class="oc-transcript-content"></div></div>';
    const scrollNode = document.getElementById('scroll');
    const content = scrollNode?.firstElementChild;
    if (!scrollNode || !content) throw new Error('missing transcript');
    const size = { scrollHeight };
    Object.defineProperty(scrollNode, 'scrollHeight', { get: () => size.scrollHeight });
    Object.defineProperty(scrollNode, 'clientHeight', { get: () => VIEWPORT_PX });
    Object.assign(content, { animate: () => ({ currentTime: 0, cancel() {}, addEventListener() {} }) });
    scrollNode.scrollTop = scrollHeight - VIEWPORT_PX;
    return { scrollNode, size };
  };

  const send = (type: string, detail: Record<string, string | number | boolean>) => {
    dom.dispatchEvent(new dom.CustomEvent(type, { detail }));
  };
  const runFrame = () => {
    const due = frames;
    frames = [];
    for (const callback of due) callback(performance.now());
  };

  test('follows a message that keeps growing while the keyboard closes', () => {
    const { scrollNode, size } = mount(2000);
    const glide = createKeyboardFollowGlide({ scrollNode, canFollow: () => true });
    send('oc:composer-morph', { phase: 'hold', direction: 'collapse', delta: 36, durationMs: 300 });
    send('oc:keyboard-anim', { phase: 'hide', slide: KEYBOARD_PX, durationMs: 300 });
    runFrame();
    expect(scrollNode.scrollTop).toBe(1600 - KEYBOARD_PX - 36);

    size.scrollHeight += 110;
    resized?.();
    expect(scrollNode.scrollTop).toBe(1710 - KEYBOARD_PX - 36);

    send('oc:keyboard-settled', { open: false });
    expect(glide.isHeld()).toBe(false);
    size.scrollHeight += 50;
    resized?.();
    expect(scrollNode.scrollTop).toBe(1710 - KEYBOARD_PX - 36);
    glide.dispose();
  });

  test('lets go of a reader who scrolls away while the keyboard closes', () => {
    const { scrollNode, size } = mount(2000);
    let following = true;
    const glide = createKeyboardFollowGlide({ scrollNode, canFollow: () => following });
    send('oc:keyboard-anim', { phase: 'hide', slide: KEYBOARD_PX, durationMs: 300 });
    runFrame();
    following = false;
    scrollNode.scrollTop = 1000;
    size.scrollHeight += 110;
    resized?.();
    expect(scrollNode.scrollTop).toBe(1000);
    glide.dispose();
  });

  test('moves by scroll position when growth hands one sticky header over to the next', () => {
    const { scrollNode, size } = mount(2000);
    const content = scrollNode.firstElementChild;
    if (!content) throw new Error('missing content');
    const glide = createKeyboardFollowGlide({ scrollNode, canFollow: () => true });
    send('oc:keyboard-anim', { phase: 'hide', slide: KEYBOARD_PX, durationMs: 300 });
    runFrame();
    const before = scrollNode.scrollTop;
    content.innerHTML = '<div data-turn-id="next"><div data-turn-sticky-header></div></div>';
    const turn = content.firstElementChild;
    if (!turn) throw new Error('missing turn');
    turn.getBoundingClientRect = () => new DOMRect(0, 50, 100, 500);
    size.scrollHeight += 110;
    resized?.();
    expect(scrollNode.scrollTop).toBe(before);
    expect(frames.length).toBe(1);
    glide.dispose();
  });

  test('leaves a reader who is not at the end where they are', () => {
    const { scrollNode, size } = mount(2000);
    scrollNode.scrollTop = 500;
    const glide = createKeyboardFollowGlide({ scrollNode, canFollow: () => false });
    send('oc:keyboard-anim', { phase: 'hide', slide: KEYBOARD_PX, durationMs: 300 });
    runFrame();
    size.scrollHeight += 110;
    resized?.();
    expect(scrollNode.scrollTop).toBe(500);
    glide.dispose();
  });
});
