import { afterEach, beforeEach, expect, test } from 'bun:test';
import { EditorState } from '@codemirror/state';
import { Window } from 'happy-dom';

import { handleComposerHostMouseDown } from '@/components/chat/composer/editor/hostMouseDown';

import { guardKeyboard } from './frame-keyboard';

const PATCHED = ['window', 'document', 'HTMLElement', 'KeyboardEvent', 'MouseEvent'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
let dom: Window;
let taken: boolean;
let requests: { requestId: number; since: number; until: number }[];
let guard: ReturnType<typeof guardKeyboard>;
let frame: HTMLIFrameElement;
let field: HTMLInputElement;

const pageTakesFocus = () => frame.focus();
const answer = (pressed: boolean) => guard.answer(requests[requests.length - 1].requestId, pressed);
const queuedMouseDown = (trusted = true) => Object.defineProperties(
  new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
  { isTrusted: { value: trusted }, timeStamp: { value: performance.now() / 2 } },
);
const click = (node: HTMLElement, keepsFocus = false) => {
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  node.dispatchEvent(press);
  if (keepsFocus) press.preventDefault();
  node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

beforeEach(() => {
  dom = new Window({ url: 'http://hub.test', settings: { disableIframePageLoading: true } });
  for (const key of PATCHED) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'window' ? dom : dom[key] });
  }
  const box = document.createElement('div');
  frame = document.createElement('iframe');
  field = document.createElement('input');
  box.append(frame);
  document.body.append(box, field);
  taken = false;
  requests = [];
  guard = guardKeyboard(frame, (check) => { requests.push(check); }, () => {
    taken = true;
    guard.stop();
    frame.remove();
  });
  field.focus();
});

afterEach(() => {
  guard.stop();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const isFocused = (element: HTMLElement) => document.activeElement === element;

test('a press queued behind a click on a line of the composer counts from that click', () => {
  const editor = document.createElement('div');
  editor.contentEditable = 'true';
  const line = document.createElement('div');
  editor.append(line);
  document.body.append(editor);
  const down = queuedMouseDown();
  editor.addEventListener('mousedown', () => {
    editor.focus();
    down.preventDefault();
  });
  line.dispatchEvent(down);
  pageTakesFocus();
  expect(requests[0].since).toBe(performance.timeOrigin + down.timeStamp);
});

const composer = () => {
  const padding = document.createElement('div');
  const editor = document.createElement('div');
  editor.contentEditable = 'true';
  padding.append(editor);
  document.body.append(padding);
  const view = {
    state: EditorState.create({ doc: 'draft' }),
    contentDOM: editor,
    documentTop: 0,
    defaultLineHeight: 20,
    lineBlockAt: () => ({ top: 0, bottom: 20 }),
    posAtCoords: () => 0,
    focus: () => editor.focus(),
    dispatch: () => undefined,
  };
  const forward = (event: MouseEvent) => handleComposerHostMouseDown(view, {
    target: padding,
    clientX: 0,
    clientY: 0,
    nativeEvent: event,
    preventDefault: () => event.preventDefault(),
  });
  return { padding, editor, forward };
};

for (const pressed of [true, false]) {
  test(`after a click on the composer's padding the page keeps the focus only with a press of its own: ${pressed}`, () => {
    const { padding, editor, forward } = composer();
    const down = queuedMouseDown();
    let focusedAt = 0;
    padding.addEventListener('mousedown', (event) => {
      forward(event);
      focusedAt = performance.timeOrigin + performance.now();
    });
    padding.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(isFocused(editor)).toBe(true);
    pageTakesFocus();
    const hostPressAt = performance.timeOrigin + down.timeStamp;
    const panelPressAt = pressed ? (hostPressAt + focusedAt) / 2 : -Infinity;
    const { since, until } = requests[0];
    expect(since).toBe(hostPressAt);
    answer(since <= panelPressAt && panelPressAt <= until);
    expect(taken).toBe(!pressed);
    expect(isFocused(pressed ? frame : editor)).toBe(true);
  });
}

for (const reason of ['untrusted', 'canceled earlier', 'for another field', 'finished']) {
  test(`a press on the composer's padding that is ${reason} cannot move the start of protection back`, () => {
    field.blur();
    const { padding, editor, forward } = composer();
    const down = queuedMouseDown(reason !== 'untrusted');
    if (reason === 'for another field' || reason === 'finished') editor.focus = () => undefined;
    padding.addEventListener('mousedown', (event) => {
      if (reason === 'canceled earlier') event.preventDefault();
      forward(event);
      if (reason === 'for another field') field.focus();
    });
    padding.dispatchEvent(down);
    if (reason === 'finished') HTMLElement.prototype.focus.call(editor);
    pageTakesFocus();
    expect(requests[0].since).toBeGreaterThan(performance.timeOrigin + down.timeStamp);
  });
}

for (const cause of ['mouse', 'keyboard', 'released', 'expired', 'canceled', 'script']) {
  test(`an input focused after mousedown dispatch only inherits its own default action: ${cause}`, async () => {
    field.blur();
    const down = queuedMouseDown();
    const device = { firesTouchEvents: false };
    Object.defineProperty(down, 'sourceCapabilities', { value: device });
    // Chromium shares the same capabilities object between clicks and key presses.
    window.addEventListener('focusin', (event) => {
      Object.defineProperties(event, {
        isTrusted: { value: true },
        sourceCapabilities: { value: cause === 'script' ? null : device },
      });
    }, { capture: true, once: true });
    field.dispatchEvent(down);
    if (cause === 'canceled') down.preventDefault();
    if (cause === 'keyboard') field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    if (cause === 'released') field.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    if (cause === 'expired') await dom.happyDOM.waitUntilComplete();
    field.focus();
    pageTakesFocus();
    const pressedAt = performance.timeOrigin + down.timeStamp;
    if (cause === 'mouse') expect(requests[0].since).toBe(pressedAt);
    else expect(requests[0].since).toBeGreaterThan(pressedAt);
  });
}

for (const reason of ['untrusted', 'canceled', 'unrelated', 'finished', 'already used']) {
  test(`a mousedown that is ${reason} cannot move the start of protection back`, () => {
    field.blur();
    const down = queuedMouseDown(reason !== 'untrusted');
    const target = reason === 'unrelated' ? document.body.appendChild(document.createElement('input')) : field;
    target.addEventListener('mousedown', () => {
      if (reason === 'canceled') down.preventDefault();
      if (reason === 'finished') return;
      field.focus();
      if (reason === 'already used') {
        field.blur();
        field.focus();
      }
    });
    target.dispatchEvent(down);
    if (reason === 'finished') field.focus();
    pageTakesFocus();
    expect(requests[0].since).toBeGreaterThan(performance.timeOrigin + down.timeStamp);
  });
}

test('a click into the page right after typing in the field takes the focus there', () => {
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  pageTakesFocus();
  expect(requests).toHaveLength(1);
  answer(true);
  expect(taken).toBe(false);
  expect(isFocused(frame)).toBe(true);
});

test('a click into the page passes on the first press after a click in the page and focus back in the field', () => {
  pageTakesFocus();
  answer(true);
  expect(isFocused(frame)).toBe(true);

  field.focus();
  pageTakesFocus();
  expect(frame.style.pointerEvents).toBe('');
  expect(requests).toHaveLength(2);
  answer(true);
  expect(taken).toBe(false);
  expect(isFocused(frame)).toBe(true);
});

test('focus that goes to the page without a click in it goes back', () => {
  pageTakesFocus();
  answer(false);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

test('a click in the page, and Tab, take the focus there', () => {
  pageTakesFocus();
  answer(true);
  expect(isFocused(frame)).toBe(true);

  field.focus();
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  pageTakesFocus();
  expect(requests).toHaveLength(1);
  expect(taken).toBe(false);
  expect(isFocused(frame)).toBe(true);
});

test('a page that takes the focus between two keys took it, whatever it says of a click', () => {
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  pageTakesFocus();
  answer(false);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

test('a page that still holds the focus after a click in a field of the app took it, even when the field moves the focus itself', () => {
  pageTakesFocus();
  answer(true);
  const button = document.createElement('button');
  document.body.append(button);
  click(button, true);
  expect(taken).toBe(false);
  click(field, true);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

for (const currentFirst of [false, true]) {
  test(`only the current focus transfer can be answered (current answer first: ${currentFirst})`, () => {
    pageTakesFocus();
    field.focus();
    pageTakesFocus();
    expect(requests).toHaveLength(2);
    const [{ requestId: stale }, { requestId: current }] = requests;
    const oldAnswer = () => guard.answer(stale, false);
    const currentAnswer = () => guard.answer(current, true);
    if (currentFirst) {
      currentAnswer();
      oldAnswer();
    } else {
      oldAnswer();
      currentAnswer();
    }
    expect(taken).toBe(false);
    expect(isFocused(frame)).toBe(true);
  });
}

test('releasing Tab in the field leaves no permission for a later focus transfer', () => {
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
  pageTakesFocus();
  expect(requests).toHaveLength(1);
  answer(false);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});
